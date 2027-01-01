// Runs the server's shell scripts in a folder of their own, as bash runs them there.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// On Windows a plain "bash" may be the one of WSL, which sees other paths.
const GIT_BASH = "C:/Program Files/Git/bin/bash.exe";
const BASH =
  process.platform === "win32" && existsSync(GIT_BASH) ? GIT_BASH : "bash";

/**
 * What a test gives as its reason to be skipped, or false when the shell can do
 * this.
 * @param {string} command
 * @param {string} needs
 */
const skipUnless = (command, needs) =>
  spawnSync(BASH, ["-c", command], { stdio: "ignore" }).status === 0
    ? false
    : `needs ${needs}, as on the server`;

// The scripts are written for the server, which is Linux. The sed and date of a
// Mac take other options, and neither a Mac nor Git Bash has flock (#772).
const NO_GNU_TOOLS = skipUnless(
  "sed --version && date -u -d now",
  "the GNU sed and date",
);
const NO_FLOCK = skipUnless("command -v flock", "flock");

/** @param {string} name */
const script = (name) =>
  fileURLToPath(new URL(`../../infra/deploy/${name}`, import.meta.url)).replace(
    /\\/g,
    "/",
  );

let folder = "";
before(() => {
  folder = mkdtempSync(join(tmpdir(), "orderpilot-deploy-")).replace(
    /\\/g,
    "/",
  );
});
after(() => {
  rmSync(folder, { recursive: true, force: true });
});
beforeEach(() => {
  rmSync(`${folder}/.env`, { force: true });
});

/**
 * @param {string} name
 * @param {string[]} [args]
 * @param {Record<string, string>} [env]
 * @returns {{ status: number | null, out: string, err: string }}
 */
function run(name, args = [], env = {}) {
  const done = spawnSync(BASH, [script(name), ...args], {
    encoding: "utf8",
    env: { ...process.env, APP_DIR: folder, ...env },
  });
  return { status: done.status, out: done.stdout, err: done.stderr };
}

const envFile = () => readFileSync(`${folder}/.env`, "utf8");

/** Every call of docker, less the words that all of them start with. */
const allCalls = () =>
  readFileSync(`${folder}/calls`, "utf8")
    .split("\n")
    .filter((call) => call !== "")
    .map((call) =>
      call
        .replace(/^compose .*?docker-compose\.prod\.yml /, "")
        .replace(/^--profile tools /, "")
        .replace("run --rm --no-deps ", "run ")
        .replace(/--user \d+:\d+ /, ""),
    );

it(
  "skips nothing where GitHub runs it",
  { skip: !process.env.GITHUB_ACTIONS },
  () => {
    assert.deepEqual([NO_GNU_TOOLS, NO_FLOCK], [false, false]);
  },
);

describe("init-env.sh", () => {
  it("writes the file once, names what is empty and shows no secret", () => {
    const first = run("init-env.sh");
    assert.equal(first.status, 0, first.err);
    assert.match(first.out, /Still empty: DEPLOY_DOMAIN DATABASE_URL /);
    const written = envFile();
    const secrets = [...written.matchAll(/^[A-Z_]+=([0-9a-f]{64})$/gm)].map(
      (match) => match[1] ?? "",
    );
    assert.equal(secrets.length, 3);
    for (const secret of secrets) assert.ok(!first.out.includes(secret));

    const second = run("init-env.sh");
    assert.equal(second.status, 0, second.err);
    assert.equal(envFile(), written);
  });

  it("says that nothing is empty, and ends well", () => {
    writeFileSync(`${folder}/.env`, "DEPLOY_DOMAIN=example.test\n");
    const done = run("init-env.sh");
    assert.equal(done.status, 0, done.err);
    assert.match(done.out, /Nothing is empty\./);
  });
});

describe("deploy.sh", { skip: NO_GNU_TOOLS }, () => {
  // What bash reads before the script. Docker notes every call, and the call that
  // holds the words in FAILS fails. The worker of the tag in BAD never beats, and
  // the API of the tag in DOWN never answers. The server holds our images with the
  // tags in IMAGES. The compose file names the images in NAMED, and those in HERE
  // have been fetched. Sleep does not wait: sixty tries end at once. The turn is
  // always free.
  const STAND_INS = `flock() { :; }
docker() {
  echo "$*" >> calls
  case "$*" in
    *"$FAILS"*) return 1 ;;
    *"exec -T api"*) ! grep -q "^IMAGE_TAG=$DOWN$" .env ;;
    *"exec -T worker"*) ! grep -q "^IMAGE_TAG=$BAD$" .env ;;
    *"ps --format"*) echo "ghcr.io/someone/orderpilot-api:$(sed -n 's/^IMAGE_TAG=//p' .env)" ;;
    "image ls"*) printf '%s\\n' $IMAGES ;;
    *"config --images") printf '%s\\n' $NAMED ;;
    "image inspect"*) case " $HERE " in *" $3 "*) ;; *) return 1 ;; esac ;;
  esac
}
sleep() { :; }
`;
  const WORKER_CHECK = "exec -T worker node dist/worker/healthcheck.js";
  const calls = () =>
    readFileSync(`${folder}/calls`, "utf8")
      .split("\n")
      .filter((call) => call.includes("compose"))
      .map((call) =>
        call.replace(/^compose .*?docker-compose\.prod\.yml /, ""),
      );
  const tagInUse = () => /^IMAGE_TAG=(.*)$/m.exec(envFile())?.[1];
  const recorded = () => readFileSync(`${folder}/.release`, "utf8");
  /** @typedef {{ bad?: string, down?: string, images?: string, named?: string, here?: string, fails?: string }} Server */
  /**
   * @param {string[]} args
   * @param {Server} [server]
   */
  const deploy = (args, { bad, down, images, named, here, fails } = {}) =>
    run("deploy.sh", args, {
      BASH_ENV: `${folder}/stand-ins.sh`,
      GHCR_USER: "someone",
      BAD: bad ?? "none-of-them",
      DOWN: down ?? "none-of-them",
      IMAGES: images ?? "",
      NAMED: named ?? "",
      HERE: here ?? "",
      FAILS: fails ?? "no such call",
    });
  /**
   * @param {string} tag
   * @param {Server} [server]
   */
  const release = (tag, server) => deploy(["release", tag], server);

  before(() => {
    writeFileSync(`${folder}/stand-ins.sh`, STAND_INS);
  });
  beforeEach(() => {
    rmSync(`${folder}/calls`, { force: true });
    writeFileSync(`${folder}/.env`, "IMAGE_TAG=old\n");
    writeFileSync(`${folder}/.release`, "old\nolder\n");
  });

  it("starts the API and the worker, waits for both, and only then the rest", () => {
    const done = release("new");
    assert.equal(done.status, 0, done.err);
    assert.deepEqual(calls(), [
      "pull api migrate web",
      "config --images",
      "--profile tools run --rm migrate",
      "up -d --remove-orphans api worker",
      "exec -T api wget -q -O /dev/null http://127.0.0.1:3000/health/ready",
      WORKER_CHECK,
      "up -d --remove-orphans",
    ]);
    assert.equal(tagInUse(), "new");
    assert.equal(recorded(), "new\nold\n");
  });

  it("fetches another image only when it is not here yet, before it touches anything", () => {
    const named = "ours:new inbox:1 store:2";
    /** @param {string} here */
    const changes = (here) => {
      rmSync(`${folder}/calls`, { force: true });
      const done = release("new", { named, here });
      assert.equal(done.status, 0, done.err);
      return allCalls().filter((call) => /^(pull|run|up) /.test(call));
    };
    const rest = [
      "run --rm migrate",
      "up -d --remove-orphans api worker",
      "up -d --remove-orphans",
    ];
    assert.deepEqual(changes("ours:new store:2"), [
      "pull api migrate web",
      "pull inbox:1",
      ...rest,
    ]);
    assert.deepEqual(changes(named), ["pull api migrate web", ...rest]);
  });

  it("goes back to the last release when the worker does not come up", () => {
    const done = release("new", { bad: "new" });
    assert.equal(done.status, 1);
    assert.match(done.err, /Release new failed at: start or health check/);
    assert.match(done.err, /Rolled back to old\./);
    assert.equal(tagInUse(), "old");
    assert.equal(recorded(), "old\nolder\n");
    const checks = calls().filter((call) => call.startsWith("exec -T worker"));
    // Sixty for the new one, and the one that finds the old one well.
    assert.equal(checks.length, 61);
  });

  for (const [what, step, fails] of [
    ["our images cannot be fetched", "pull", "pull api migrate web"],
    ["another image cannot be fetched", "pull", "pull inbox:1"],
    ["the other images are not named", "pull", "config --images"],
    ["the migration fails", "migrate", "run --rm migrate"],
  ]) {
    it(`leaves what runs alone when ${what}`, () => {
      const done = release("new", { named: "inbox:1", fails });
      assert.equal(done.status, 1);
      assert.ok(
        done.err.includes(`Release new failed at: ${step}\n`),
        done.err,
      );
      assert.deepEqual(
        calls().filter((call) => call.startsWith("up ")),
        [],
      );
      assert.equal(tagInUse(), "old");
      assert.equal(recorded(), "old\nolder\n");
    });
  }

  it("changes nothing when it may not read the images, and signs out", () => {
    const done = release("new", { fails: "login ghcr.io" });
    assert.equal(done.status, 1);
    assert.deepEqual(allCalls(), [
      "login ghcr.io -u someone --password-stdin",
      "logout ghcr.io",
    ]);
    assert.equal(tagInUse(), "old");
  });

  it("does nothing for a word it does not know", () => {
    const done = deploy(["roll-back"]);
    assert.equal(done.status, 2);
    assert.match(done.err, /^Usage:/);
    assert.equal(existsSync(`${folder}/calls`), false);
  });

  describe("rollback", () => {
    it("starts the release before, and records that they changed places", () => {
      const done = deploy(["rollback"]);
      assert.equal(done.status, 0, done.err);
      assert.deepEqual(calls(), [
        "config --images",
        "up -d --remove-orphans api worker",
        "exec -T api wget -q -O /dev/null http://127.0.0.1:3000/health/ready",
        WORKER_CHECK,
        "up -d --remove-orphans",
      ]);
      assert.equal(tagInUse(), "older");
      assert.equal(recorded(), "older\nold\n");
    });

    it("fetches an image that is missing first, and touches nothing when it cannot", () => {
      const named = "ours:older inbox:1";
      const good = deploy(["rollback"], { named, here: "ours:older" });
      assert.equal(good.status, 0, good.err);
      const changes = allCalls().filter((call) => /^(pull|up) /.test(call));
      assert.deepEqual(changes, [
        "pull inbox:1",
        "up -d --remove-orphans api worker",
        "up -d --remove-orphans",
      ]);

      rmSync(`${folder}/calls`);
      const away = deploy(["rollback"], { named, fails: "pull inbox:1" });
      assert.equal(away.status, 1);
      assert.match(away.err, /Nothing that runs was touched\./);
      assert.deepEqual(
        calls().filter((call) => call.startsWith("up ")),
        [],
      );
      // The first one made "older" the release in use.
      assert.equal(tagInUse(), "older");
      assert.equal(recorded(), "older\nold\n");
    });

    it("leaves the tag in use when the release before does not start", () => {
      const done = deploy(["rollback"], { bad: "older" });
      assert.equal(done.status, 1);
      assert.match(done.err, /Roll-back to older failed\./);
      assert.equal(tagInUse(), "old");
      assert.equal(recorded(), "old\nolder\n");
    });

    for (const [what, record] of [
      ["the first release", "old\nnone\n"],
      ["the same commit released twice", "old\nold\n"],
      ["one line", "old\n"],
    ]) {
      it(`has nothing to go back to after ${String(what)}`, () => {
        writeFileSync(`${folder}/.release`, String(record));
        const done = deploy(["rollback"]);
        assert.equal(done.status, 1);
        assert.match(done.err, /No previous release is recorded\./);
        assert.equal(existsSync(`${folder}/calls`), false);
        assert.equal(tagInUse(), "old");
      });
    }
  });

  describe("with no release recorded", () => {
    beforeEach(() => {
      rmSync(`${folder}/.release`);
      writeFileSync(
        `${folder}/.env`,
        "IMAGE_TAG=byhand\nREGISTRY_PREFIX=ghcr.io/someone/orderpilot\n",
      );
    });

    it("goes back to the version that ran when the new one does not start", () => {
      const done = release("new", { bad: "new" });
      assert.equal(done.status, 1);
      assert.match(done.err, /Rolled back to byhand\./);
      assert.equal(tagInUse(), "byhand");
      assert.equal(existsSync(`${folder}/.release`), false);
    });

    it("records the version that ran, and keeps its images", () => {
      const done = release("new", { images: "new byhand stale" });
      assert.equal(done.status, 0, done.err);
      assert.equal(recorded(), "new\nbyhand\n");
      const removed = readFileSync(`${folder}/calls`, "utf8")
        .split("\n")
        .filter((call) => call.startsWith("image rm"));
      assert.deepEqual(removed, [
        "image rm ghcr.io/someone/orderpilot-api:stale",
        "image rm ghcr.io/someone/orderpilot-migrate:stale",
        "image rm ghcr.io/someone/orderpilot-web:stale",
      ]);
    });

    it("has nothing to go back to when nothing answers", () => {
      const done = release("new", { down: "byhand" });
      assert.equal(done.status, 0, done.err);
      assert.equal(recorded(), "new\nnone\n");
    });
  });
});

describe("the turns of a release, a backup and a reset", () => {
  it("starts nothing while another one is at work", () => {
    writeFileSync(`${folder}/.env`, "BACKUP_S3_BUCKET=copies\nIMAGE_TAG=a\n");
    writeFileSync(
      `${folder}/busy.sh`,
      'flock() { return 1; }\ndocker() { echo "docker $*"; }\n',
    );
    for (const [name, ...args] of [
      ["backup.sh"],
      ["backup.sh", "reset"],
      ["deploy.sh", "rollback"],
      ["deploy.sh", "start"],
      ["deploy.sh", "release", "new"],
    ]) {
      const done = run(name ?? "", args, {
        BASH_ENV: `${folder}/busy.sh`,
        GHCR_USER: "someone",
      });
      assert.equal(done.status, 1, `${String(name)} ${args.join(" ")}`);
      assert.match(done.err, /for half an hour\./);
      assert.equal(done.out, "");
    }
  });

  for (const [name, args, first] of [
    ["deploy.sh", ["start"], / start api worker$/],
    ["backup.sh", [], / backup sh -c pg_dump /],
  ]) {
    it(
      `waits for the other one to end, and then goes on: ${String(name)}`,
      { skip: NO_FLOCK, timeout: 60_000 },
      async () => {
        writeFileSync(
          `${folder}/.env`,
          "BACKUP_S3_BUCKET=copies\nIMAGE_TAG=a\nDEMO_RESET=off\n",
        );
        // At noon in Singapore: at night a backup goes on to the reset of the demo,
        // which has tests of its own below.
        writeFileSync(
          `${folder}/turns.sh`,
          `docker() { echo "$*" >> "${folder}/order"; }\ndate() { shift; command date -u -d 2026-12-30T04:00:00Z "$@"; }\n`,
        );
        rmSync(`${folder}/order`, { force: true });
        const other = spawn(
          BASH,
          [
            "-c",
            'cd "$1" && exec 9<. && flock 9 && echo mine && sleep 1 && echo "the other one ends" >> order',
            "other",
            folder,
          ],
          { stdio: ["ignore", "pipe", "inherit"] },
        );
        await once(other.stdout, "data");
        const done = run(String(name), /** @type {string[]} */ (args), {
          BASH_ENV: `${folder}/turns.sh`,
          BACKUP_DIR: folder,
        });
        assert.equal(done.status, 0, done.err);
        const order = readFileSync(`${folder}/order`, "utf8").split("\n");
        assert.equal(order[0], "the other one ends");
        assert.match(order[1] ?? "", /** @type {RegExp} */ (first));
      },
    );
  }
});

describe("backup.sh", { skip: NO_GNU_TOOLS }, () => {
  // What bash reads before the scripts. NOW is the time, and a call of docker that
  // holds the words in FAILS fails. SIGNAL comes during the reset, and once more
  // while the site is being started again.
  const STAND_INS = `flock() { :; }
sleep() { :; }
timeout() { shift; "$@"; }
date() { shift; command date -u -d "$NOW" "$@"; }
cut_off() { if [ -n "$SIGNAL" ]; then kill -s "$SIGNAL" $$; fi; }
docker() {
  echo "$*" >> calls
  case "$*" in
    *"$FAILS"*) return "\${CODE:-1}" ;;
    *pg_dump*) touch "$BACKUP_DIR/$(grep -o 'db-[-0-9T]*\\.dump' <<<"$*" | head -n1)" ;;
    *"ps --services"*) printf '%s\\n' $RUNNING ;;
    *"demo-reset.js run"*) cut_off ;;
    "rm -f"*) if grep -q "demo-reset.js run" calls; then cut_off; fi ;;
  esac
}
`;
  const NIGHT = "2026-12-29 19:30:05Z";
  const DAY = "2026-12-29 02:00:00Z";
  const COPY = "db-2026-12-29.dump";
  const RESET =
    "run --name orderpilot-demo-reset migrate node dist/database/demo-reset/demo-reset.js";
  const copies = () => readdirSync(`${folder}/copies`).sort();
  /** @param {string} file */
  const saved = (file) => [
    `run backup sh -c pg_dump --format=custom --no-owner --file=/backups/${file}.partial "$DIRECT_URL" && mv /backups/${file}.partial /backups/${file}`,
    `run backup-upload s3 cp /backups/${file} s3://copies/db/${file} --only-show-errors`,
  ];
  const API =
    "exec -T api wget -q -O /dev/null http://127.0.0.1:3000/health/ready";
  const WORKER = "exec -T worker node dist/worker/healthcheck.js";
  /** The site starts: the container of the reset is gone first. */
  const STARTED = [
    "rm -f orderpilot-demo-reset",
    "start api worker",
    API,
    WORKER,
  ];
  /** And then, only after a reset that worked, the messages go too. */
  const EMPTIED = "restart mailpit";
  /** Up to the moment the site stops. @param {string} [file] */
  const looked = (file = COPY) => [
    ...saved(file),
    `run backup pg_restore --file=/dev/null /backups/${file}`,
    "ps --services --status running",
    "rm -f orderpilot-demo-reset",
    `${RESET} check --backup ${file}`,
  ];
  const stopped = (file = COPY) => [
    ...looked(file),
    "stop api worker",
    `${RESET} run --backup ${file}`,
  ];
  /**
   * @param {string[]} [args]
   * @param {{ now?: string, fails?: string, code?: number, running?: string, signal?: string, env?: string }} [server]
   */
  const backup = (args = [], server = {}) => {
    writeFileSync(
      `${folder}/.env`,
      `BACKUP_S3_BUCKET=copies\n${server.env ?? ""}`,
    );
    return run("backup.sh", args, {
      BASH_ENV: `${folder}/night.sh`,
      BACKUP_DIR: `${folder}/copies`,
      NOW: server.now ?? NIGHT,
      FAILS: server.fails ?? "no such call",
      CODE: String(server.code ?? 1),
      RUNNING: server.running ?? "api caddy redis web worker",
      SIGNAL: server.signal ?? "",
    });
  };

  before(() => {
    writeFileSync(`${folder}/night.sh`, STAND_INS);
    // reset-demo.sh and deploy.sh stand beside backup.sh on the server.
    for (const name of ["reset-demo.sh", "deploy.sh"]) {
      writeFileSync(`${folder}/${name}`, readFileSync(script(name)));
    }
  });
  beforeEach(() => {
    rmSync(`${folder}/calls`, { force: true });
    rmSync(`${folder}/copies`, { recursive: true, force: true });
    mkdirSync(`${folder}/copies`);
  });

  it("names the bucket setting when its line is missing", () => {
    writeFileSync(`${folder}/.env`, "DEPLOY_DOMAIN=example.test\n");
    const done = run("backup.sh");
    assert.notEqual(done.status, 0);
    assert.match(done.err, /BACKUP_S3_BUCKET is empty in \.env/);
  });

  it("makes a copy by day and leaves the demo alone", () => {
    const done = backup([], { now: DAY });
    assert.equal(done.status, 0, done.err);
    assert.match(done.out, /^Backup db-2026-12-29\.dump done\.$/m);
    assert.deepEqual(allCalls(), saved(COPY));
    assert.deepEqual(copies(), [COPY]);
  });

  it("removes what is more than a week old, also what a failed copy left behind", () => {
    for (const [name, days] of [
      ["db-2026-12-20.dump", 8.5],
      ["db-2026-12-20.dump.partial", 8.5],
      ["db-2026-12-21.dump", 7.5],
      ["notes.txt", 100],
    ]) {
      const file = `${folder}/copies/${String(name)}`;
      writeFileSync(file, "");
      const then = Date.now() / 1000 - Number(days) * 86_400;
      utimesSync(file, then, then);
    }
    assert.equal(backup([], { now: DAY }).status, 0);
    assert.deepEqual(copies(), ["db-2026-12-21.dump", COPY, "notes.txt"]);
  });

  it("only says where to read how a copy is put back", () => {
    const done = backup(["restore", COPY]);
    assert.equal(done.status, 2);
    assert.match(done.out, /docs\/deploy\.md, section 'Restore a backup'/);
    assert.equal(existsSync(`${folder}/calls`), false);
  });

  it("keeps the first copy of a day and gives the second one the time", () => {
    writeFileSync(`${folder}/copies/${COPY}`, "from before the reset");
    const second = "db-2026-12-29T020000.dump";
    const done = backup([], { now: DAY });
    assert.equal(done.status, 0, done.err);
    assert.deepEqual(allCalls(), saved(second));
    assert.deepEqual(copies(), [COPY, second]);
    assert.equal(
      readFileSync(`${folder}/copies/${COPY}`, "utf8"),
      "from before the reset",
    );
  });

  it("does nothing for a word it does not know", () => {
    const done = backup(["rest"]);
    assert.equal(done.status, 2);
    assert.match(done.err, /^Usage:/);
    assert.equal(existsSync(`${folder}/calls`), false);
  });

  describe("and then the reset of the demo", () => {
    for (const [when, args, now] of [
      ["at 03:30", [], NIGHT],
      ["at 04:59", [], "2026-12-29 20:59:59Z"],
      ["by hand at noon", ["reset"], "2026-12-29 04:00:00Z"],
    ]) {
      it(`looks first, stops the site, resets, starts it again and empties the inbox: ${String(when)}`, () => {
        const done = backup(/** @type {string[]} */ (args), {
          now: String(now),
        });
        assert.equal(done.status, 0, done.err);
        assert.deepEqual(allCalls(), [...stopped(), ...STARTED, EMPTIED]);
        assert.match(done.out, /The demo is fresh, and the site runs\./);
      });
    }

    for (const now of ["2026-12-29 18:59:59Z", "2026-12-29 21:00:00Z"]) {
      it(`does not come at ${now.slice(11, 19)} UTC`, () => {
        assert.equal(backup([], { now }).status, 0);
        assert.deepEqual(allCalls(), saved(COPY));
      });
    }

    for (const word of ["off", "false", "On"]) {
      it(`is held by DEMO_RESET=${word}`, () => {
        const done = backup([], { env: `DEMO_RESET=${word}\n` });
        assert.equal(done.status, 0, done.err);
        assert.deepEqual(allCalls(), saved(COPY));
        assert.match(done.out, /so the demo keeps its data/);
      });
    }

    it("is not held by DEMO_RESET=on", () => {
      assert.equal(backup([], { env: "DEMO_RESET=on\n" }).status, 0);
      assert.deepEqual(allCalls(), [...stopped(), ...STARTED, EMPTIED]);
    });

    for (const [what, server, count, words] of [
      ["the copy fails", { fails: "pg_dump" }, 1, /^$/],
      ["the upload fails", { fails: "backup-upload" }, 2, /^$/],
      [
        "the copy cannot be read",
        { fails: "pg_restore" },
        3,
        /cannot be read\. Not reset\./,
      ],
      [
        "somebody took the site down",
        { running: "caddy redis" },
        4,
        /somebody may be at work here/,
      ],
      [
        "it is refused",
        { fails: "demo-reset.js check", code: 3 },
        6,
        /The site was not touched\./,
      ],
    ]) {
      it(`never stops the site when ${String(what)}`, () => {
        const done = backup([], /** @type {object} */ (server));
        assert.equal(done.status, 1);
        assert.deepEqual(allCalls(), looked().slice(0, Number(count)));
        assert.match(done.err, /** @type {RegExp} */ (words));
      });
    }

    it("starts the site again when the reset fails, and ends with its code", () => {
      const done = backup([], { fails: "demo-reset.js run", code: 4 });
      assert.equal(done.status, 4);
      assert.deepEqual(allCalls(), [...stopped(), ...STARTED]);
      assert.match(done.err, /ended with code 4.* The site runs\./);
    });

    it("empties the inbox too when a fresh demo has something left over, and ends with its code", () => {
      const left = { fails: "demo-reset.js run", code: 5 };
      const done = backup([], left);
      assert.equal(done.status, 5);
      assert.deepEqual(allCalls(), [...stopped(), ...STARTED, EMPTIED]);
      assert.match(done.err, /ended with code 5.* The site runs\./);
    });

    it("goes on when there is no container of an earlier reset to remove", () => {
      const done = backup([], { fails: "rm -f orderpilot-demo-reset" });
      assert.equal(done.status, 0, done.err);
      assert.deepEqual(allCalls(), [...stopped(), ...STARTED, EMPTIED]);
    });

    it("says so when the inbox keeps its messages, and is red", () => {
      const done = backup([], { fails: EMPTIED });
      assert.equal(done.status, 1);
      assert.deepEqual(allCalls(), [...stopped(), ...STARTED, EMPTIED]);
      assert.match(done.out, /The demo is fresh, and the site runs\./);
      assert.match(done.err, /The test inbox was not emptied\./);
    });

    it("starts the site again when it cannot be stopped", () => {
      const done = backup([], { fails: "stop api worker" });
      assert.equal(done.status, 1);
      assert.deepEqual(allCalls(), [
        ...looked(),
        "stop api worker",
        ...STARTED,
      ]);
    });

    for (const [signal, code] of [
      ["TERM", 143],
      ["HUP", 129],
      ["INT", 130],
    ]) {
      it(`starts the site again when it is cut off by ${String(signal)}, also when that comes twice`, () => {
        const done = backup([], { signal: String(signal) });
        assert.equal(done.status, code);
        assert.deepEqual(allCalls(), [...stopped(), ...STARTED]);
      });
    }

    it("says so when the site does not come back", () => {
      const done = backup([], { fails: "start api worker" });
      assert.equal(done.status, 1);
      assert.match(done.err, /The API or the worker does not answer\./);
      assert.doesNotMatch(done.out, /the site runs/);
    });

    it("needs the copy of backup.sh", () => {
      /** @type {(args: string[], env: Record<string, string>) => void} */
      const refuses = (args, env) => {
        const done = run("reset-demo.sh", args, {
          BASH_ENV: `${folder}/night.sh`,
          ...env,
        });
        assert.equal(done.status, 2);
        assert.match(done.err, /bash backup\.sh reset/);
        assert.equal(existsSync(`${folder}/calls`), false);
      };
      refuses([COPY], {});
      refuses([], { HAS_TURN: "yes" });
    });
  });
});
