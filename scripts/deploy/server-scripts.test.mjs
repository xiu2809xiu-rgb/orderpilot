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
 * @returns {{ status: number | null, out: string, err: string }}
 */
function run(name) {
  const done = spawnSync(BASH, [script(name)], {
    encoding: "utf8",
    env: { ...process.env, APP_DIR: folder },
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

describe("backup.sh", () => {
  it("names the bucket setting when its line is missing", () => {
    writeFileSync(`${folder}/.env`, "DEPLOY_DOMAIN=example.test\n");
    const done = run("backup.sh");
    assert.notEqual(done.status, 0);
    assert.match(done.err, /BACKUP_S3_BUCKET is empty in \.env/);
  });
});
