// `pnpm eval`: reads the demo, hold-out and Chromium-printed POs with the Mock
// AI, scores each field against its ground truth, runs the cases through
// promptfoo, and applies the gate (ADR 0093). It needs no key, no network and
// no stack, and it refuses to run if a key or a real provider is in sight.
//
// The numbers it prints prove the harness works and guard against regressions.
// The mock was tuned on these templates, so they are not a measure of accuracy
// on real documents: that figure comes only from `pnpm eval:app`.
//
// promptfoo is installed apart from the workspace, in tools/ai-eval, so its
// large dependency tree never reaches the main lockfile or any image:
//   pnpm --dir tools/ai-eval install --frozen-lockfile

import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { childEnv, refusals } from "./eval-guard.mjs";
import { resolveCommand } from "./local-setup.mjs";

const REPO_ROOT = join(import.meta.dirname, "..");
const OUT = join(REPO_ROOT, "eval-out");
const API = join(REPO_ROOT, "apps/api");
const TOOLS = join(REPO_ROOT, "tools/ai-eval");
const TSX = join(API, "node_modules/tsx/dist/cli.mjs");
const PROMPTFOO = join(TOOLS, "node_modules/promptfoo/dist/src/entrypoint.js");
// Started without a shell, the way pnpm local:setup starts pnpm.
const BUILD = resolveCommand(
  "pnpm --filter @orderpilot/synthetic-documents... run build",
);

/**
 * @param {string} label
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd: string, env: Record<string, string> }} options
 */
function step(label, command, args, { cwd, env }) {
  console.log(`> ${label}`);
  const run = spawnSync(command, args, { cwd, env, stdio: "inherit" });
  return run.status ?? 1;
}

function main() {
  const reasons = refusals(process.env, process.argv.slice(2));
  if (reasons.length > 0) {
    console.error(`pnpm eval refused to run:\n- ${reasons.join("\n- ")}`);
    return 1;
  }
  if (!existsSync(PROMPTFOO)) {
    console.error(
      "promptfoo is not installed. Run: pnpm --dir tools/ai-eval install --frozen-lockfile",
    );
    return 1;
  }
  mkdirSync(OUT, { recursive: true });
  // An old result must never stand in for a run that did not finish.
  rmSync(join(OUT, "results.json"), { force: true });
  rmSync(join(OUT, "report.md"), { force: true });
  const env = childEnv(process.env, OUT);

  const steps = [
    () =>
      step("build the synthetic documents", BUILD.file, BUILD.args, {
        cwd: REPO_ROOT,
        env,
      }),
    () =>
      step(
        "write the hold-out POs",
        process.execPath,
        [
          join(REPO_ROOT, "packages/synthetic-documents/dist/cli/holdout.js"),
          join(OUT, "holdout"),
        ],
        { cwd: REPO_ROOT, env },
      ),
    () =>
      step(
        "list the cases",
        process.execPath,
        [TSX, "eval/eval-cli.ts", "cases", join(OUT, "cases.json")],
        { cwd: API, env },
      ),
    () =>
      step(
        "run promptfoo",
        process.execPath,
        [
          PROMPTFOO,
          "eval",
          "-c",
          join(TOOLS, "promptfooconfig.yaml"),
          "-o",
          join(OUT, "results.json"),
          "--no-cache",
          "--no-progress-bar",
          "-j",
          "4",
        ],
        { cwd: TOOLS, env },
      ),
  ];
  for (const run of steps) {
    // promptfoo's own exit code is not the verdict, but a failed step before it is a failed run.
    const status = run();
    if (status !== 0) {
      console.error(
        "A step failed, so the run has no verdict. The gate fails.",
      );
      return 1;
    }
  }
  const gate = step(
    "apply the gate",
    process.execPath,
    [TSX, "eval/eval-cli.ts", "gate", join(OUT, "results.json"), OUT],
    { cwd: API, env },
  );
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary && existsSync(join(OUT, "report.md"))) {
    appendFileSync(
      summary,
      `${readFileSync(join(OUT, "report.md"), "utf8")}\n`,
    );
  }
  return gate;
}

process.exitCode = main();
