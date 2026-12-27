// Runs the server's shell scripts in a folder of their own, as bash runs them there.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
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

describe("deploy.sh", () => {
  // What bash reads before the script. Docker notes every call, and the call that
  // holds the words in FAILS fails. The worker of the tag in BAD never beats, and
  // the API of the tag in DOWN never answers. The server holds the images named in
  // IMAGES. Sleep does not wait: sixty tries end at once.
  const STAND_INS = `docker() {
  echo "$*" >> calls
  case "$*" in
    *"$FAILS"*) return 1 ;;
    *"exec -T api"*) ! grep -q "^IMAGE_TAG=$DOWN$" .env ;;
    *"exec -T worker"*) ! grep -q "^IMAGE_TAG=$BAD$" .env ;;
    *"ps --format"*) echo "ghcr.io/someone/orderpilot-api:$(sed -n 's/^IMAGE_TAG=//p' .env)" ;;
    "image ls"*) printf '%s\\n' $IMAGES ;;
  esac
}
sleep() { :; }
`;
  const WORKER_CHECK =
    "exec -T worker sh -c test ! -e dist/worker/healthcheck.js || node dist/worker/healthcheck.js";
  const calls = () =>
    readFileSync(`${folder}/calls`, "utf8")
      .split("\n")
      .filter((call) => call.includes("compose"))
      .map((call) =>
        call.replace(/^compose .*?docker-compose\.prod\.yml /, ""),
      );
  const tagInUse = () => /^IMAGE_TAG=(.*)$/m.exec(envFile())?.[1];
  const recorded = () => readFileSync(`${folder}/.release`, "utf8");
  /**
   * @param {string} tag
   * @param {{ bad?: string, down?: string, images?: string, fails?: string }} [server]
   */
  const release = (tag, { bad, down, images, fails } = {}) =>
    run("deploy.sh", ["release", tag], {
      BASH_ENV: `${folder}/stand-ins.sh`,
      GHCR_USER: "someone",
      BAD: bad ?? "none-of-them",
      DOWN: down ?? "none-of-them",
      IMAGES: images ?? "",
      FAILS: fails ?? "no such call",
    });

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
      "--profile tools run --rm migrate",
      "up -d --remove-orphans api worker",
      "exec -T api wget -q -O /dev/null http://127.0.0.1:3000/health/ready",
      WORKER_CHECK,
      "up -d --remove-orphans",
    ]);
    assert.equal(tagInUse(), "new");
    assert.equal(recorded(), "new\nold\n");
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

  for (const [step, fails] of [
    ["pull", "pull api migrate web"],
    ["migrate", "run --rm migrate"],
  ]) {
    it(`leaves what runs alone when the step "${step}" fails`, () => {
      const done = release("new", { fails });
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

describe("backup.sh", () => {
  it("names the bucket setting when its line is missing", () => {
    writeFileSync(`${folder}/.env`, "DEPLOY_DOMAIN=example.test\n");
    const done = run("backup.sh");
    assert.notEqual(done.status, 0);
    assert.match(done.err, /BACKUP_S3_BUCKET is empty in \.env/);
  });
});
