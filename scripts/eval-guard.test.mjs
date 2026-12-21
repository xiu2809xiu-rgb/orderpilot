import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { aiKeyNames, childEnv, refusals } from "./eval-guard.mjs";

const ROOT = join(import.meta.dirname, "..");
// Text that looks like nothing real, so no scanner takes it for a key.
const FAKE = "not-a-real-key-for-tests-7f3a";

describe("the secrets the guard looks for", () => {
  it("are the optional secrets of the config schema, all of them", () => {
    assert.deepEqual(aiKeyNames().sort(), [
      "AI_API_KEY",
      "AI_BEDROCK_ACCESS_KEY_ID",
      "AI_BEDROCK_SECRET_ACCESS_KEY",
      "AI_BEDROCK_SESSION_TOKEN",
      "ANTHROPIC_API_KEY",
      "GEMINI_API_KEY",
      "GROQ_API_KEY",
    ]);
  });

  it("pick up a key added to the schema without a second list", () => {
    const text =
      "  NEW_PROVIDER_API_KEY: optionalSecret,\n  AI_OTHER_TOKEN: optionalSecret,\n  PORT: z.number(),\n";
    assert.deepEqual(aiKeyNames(text), [
      "NEW_PROVIDER_API_KEY",
      "AI_OTHER_TOKEN",
    ]);
  });
});

describe("pnpm eval refuses", () => {
  const keys = aiKeyNames();
  it("to run in CI with any AI key in the environment", () => {
    for (const name of keys) {
      const reasons = refusals({ CI: "true", [name]: FAKE }, [], keys);
      assert.equal(reasons.length, 1, name);
      assert.match(reasons[0] ?? "", new RegExp(name));
    }
  });

  it("to run with a provider other than the mock, in CI or not", () => {
    assert.equal(
      refusals({ CI: "1", AI_PROVIDER: "gemini" }, [], keys).length,
      1,
    );
    assert.equal(refusals({ AI_PROVIDER: "anthropic" }, [], keys).length, 1);
  });

  it("a --providers flag, in CI or not", () => {
    assert.equal(refusals({}, ["--providers", "gemini"], keys).length, 1);
    assert.equal(refusals({ CI: "1" }, ["--providers=claude"], keys).length, 1);
  });

  it("EVAL_ALLOW_PAID in CI", () => {
    assert.equal(
      refusals({ CI: "true", EVAL_ALLOW_PAID: "1" }, [], keys).length,
      1,
    );
  });

  it("nothing on a clean run, with the mock or no provider named, and a key a person keeps locally", () => {
    assert.deepEqual(refusals({ CI: "true" }, [], keys), []);
    assert.deepEqual(refusals({ AI_PROVIDER: "mock" }, [], keys), []);
    assert.deepEqual(refusals({ GEMINI_API_KEY: FAKE }, [], keys), []);
  });
});

describe("the environment of a child process", () => {
  it("holds no AI key, however it got into the shell, and sets promptfoo's switches", () => {
    const keys = aiKeyNames();
    const env = childEnv(
      { PATH: "/bin", GEMINI_API_KEY: FAKE, AI_BEDROCK_SESSION_TOKEN: FAKE },
      "/x/eval-out",
      keys,
    );
    for (const name of keys) assert.equal(env[name], undefined, name);
    assert.equal(env.PATH, "/bin");
    assert.equal(env.AI_PROVIDER, "mock");
    assert.equal(env.PROMPTFOO_DISABLE_TELEMETRY, "1");
    assert.equal(env.PROMPTFOO_DISABLE_UPDATE, "1");
    assert.equal(env.PROMPTFOO_CACHE_ENABLED, "false");
    assert.match(env.PROMPTFOO_CONFIG_DIR ?? "", /eval-out/);
  });
});

describe("the script itself", () => {
  it("exits with 1 and names the key when CI is set and a key is present, before it starts anything", () => {
    const run = spawnSync(process.execPath, [join(ROOT, "scripts/eval.mjs")], {
      env: { ...process.env, CI: "true", GEMINI_API_KEY: FAKE },
      encoding: "utf8",
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /refused to run/);
    assert.match(run.stderr, /GEMINI_API_KEY/);
    assert.doesNotMatch(run.stderr + run.stdout, new RegExp(FAKE));
  });

  it("is not reachable from pnpm test or any recursive script", () => {
    const root = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    assert.equal(root.scripts.eval, "node scripts/eval.mjs");
    for (const [name, command] of Object.entries(root.scripts)) {
      if (name === "test" || name === "eval:app") continue;
      assert.doesNotMatch(command, /eval:app|scripts\/eval-app/, name);
    }
    assert.doesNotMatch(root.scripts.test, /eval/);
  });
});

describe("promptfoo stays out of the workspace and the images", () => {
  /** @param {string} path */
  const text = (path) => readFileSync(join(ROOT, path), "utf8");

  it("is in no package.json, no lockfile and no workspace of the main install", () => {
    assert.doesNotMatch(text("pnpm-lock.yaml"), /promptfoo/);
    for (const path of [
      "package.json",
      "apps/api/package.json",
      "apps/web/package.json",
      "apps/e2e/package.json",
    ]) {
      assert.doesNotMatch(text(path), /promptfoo/, path);
    }
    assert.doesNotMatch(text("pnpm-workspace.yaml"), /tools/);
  });

  it("is pinned exactly in tools/ai-eval, which has its own lockfile and its own rules", () => {
    const pkg = JSON.parse(text("tools/ai-eval/package.json"));
    assert.match(pkg.devDependencies.promptfoo, /^\d+\.\d+\.\d+$/);
    assert.match(text("tools/ai-eval/pnpm-lock.yaml"), /promptfoo@/);
    const rules = text("tools/ai-eval/pnpm-workspace.yaml");
    assert.match(rules, /minimumReleaseAge: 10080/);
    assert.match(rules, /trustPolicy: no-downgrade/);
  });

  it("is left out of every Docker build context", () => {
    const ignore = text(".dockerignore").split("\n");
    assert.ok(ignore.includes("tools/"));
    assert.ok(ignore.includes("eval-out/"));
  });
});
