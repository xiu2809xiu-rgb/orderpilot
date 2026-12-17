// The refusals of the accuracy harness (ADR 0093), kept apart from the scripts
// that run it so a test can try each one. `pnpm eval` reads PDFs with the Mock
// AI and never needs a key, so any sign of a real provider in its environment
// is a reason to stop, and in CI it is the only answer.

import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO_ROOT = join(import.meta.dirname, "..");
const ENV_SCHEMA = join(REPO_ROOT, "apps/api/src/config/env.schema.ts");

/**
 * The names of the secrets the AI gateway reads, taken from the config schema
 * itself so a key added there is covered here without a second list to keep.
 *
 * @param {string} [schemaText]
 * @returns {string[]}
 */
export function aiKeyNames(schemaText = readFileSync(ENV_SCHEMA, "utf8")) {
  const names = [
    ...schemaText.matchAll(
      /^\s*(AI_[A-Z0-9_]+|[A-Z0-9_]*API_KEY):\s*optionalSecret/gm,
    ),
  ].map((m) => m[1] ?? "");
  return [...new Set(names)];
}

/** @param {string | undefined} value */
const truthy = (value) =>
  value !== undefined && value !== "" && value !== "0" && value !== "false";

/**
 * Returns the reasons `pnpm eval` must not run, or an empty list.
 *
 * @param {Record<string, string | undefined>} env
 * @param {string[]} argv the arguments after the script name
 * @param {string[]} [keyNames]
 * @returns {string[]}
 */
export function refusals(env, argv, keyNames = aiKeyNames()) {
  const reasons = [];
  const inCi = truthy(env.CI);
  const provider = env.AI_PROVIDER;
  const keys = keyNames.filter((name) => (env[name] ?? "") !== "");
  if (argv.some((a) => a === "--providers" || a.startsWith("--providers="))) {
    reasons.push(
      "A provider cannot be chosen. pnpm eval reads POs with the Mock AI only; a real model is tried through the running app with pnpm eval:app.",
    );
  }
  if (provider !== undefined && provider !== "" && provider !== "mock") {
    reasons.push(
      `AI_PROVIDER is ${provider}. pnpm eval only uses the Mock AI, so unset it.`,
    );
  }
  if (inCi && keys.length > 0) {
    reasons.push(
      `CI is set and ${keys.join(", ")} ${keys.length === 1 ? "is" : "are"} present. A key must never be in the environment of a CI run.`,
    );
  }
  if (inCi && truthy(env.EVAL_ALLOW_PAID)) {
    reasons.push(
      "EVAL_ALLOW_PAID is set in CI. Paid runs are never made there.",
    );
  }
  return reasons;
}

/**
 * The environment a child process gets: the shell's, without any secret the AI
 * gateway reads, and with promptfoo's telemetry, update check, sharing and
 * cache off and its own store inside eval-out.
 *
 * @param {Record<string, string | undefined>} env
 * @param {string} outFolder
 * @param {string[]} [keyNames]
 * @returns {Record<string, string>}
 */
export function childEnv(env, outFolder, keyNames = aiKeyNames()) {
  /** @type {Record<string, string>} */
  const clean = {};
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && !keyNames.includes(name)) clean[name] = value;
  }
  return {
    ...clean,
    AI_PROVIDER: "mock",
    PROMPTFOO_DISABLE_TELEMETRY: "1",
    PROMPTFOO_DISABLE_UPDATE: "1",
    // Unconfirmed name: the spike could not show it does anything. Nothing relies on it.
    PROMPTFOO_DISABLE_SHARING: "1",
    PROMPTFOO_CACHE_ENABLED: "false",
    // A failed document must not fail promptfoo: the gate in our code decides.
    PROMPTFOO_FAILED_TEST_EXIT_CODE: "0",
    PROMPTFOO_CONFIG_DIR: join(outFolder, "promptfoo"),
  };
}
