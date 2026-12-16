// Merges Trivy's SARIF reports, one per image, into one run under one code-scanning
// category (P-24 part 2). One category per job, rather than one per image, keeps
// an alert's life simple: every weekly upload names the same category, so a finding
// that is fixed closes, and an image that moves to a new tag leaves no category
// behind with open alerts nobody uploads to again.
//
// Usage: node scripts/ci/merge-sarif.mjs <folder of .sarif files> <category> <out file>

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * @typedef {{ id: string }} Rule
 * @typedef {{ ruleId?: string, ruleIndex?: number } & Record<string, unknown>} Result
 * @typedef {{
 *   tool: { driver: { rules?: Rule[] } & Record<string, unknown> },
 *   results?: Result[],
 * } & Record<string, unknown>} Run
 * @typedef {{ version: string, $schema?: string, runs: Run[] }} Log
 */

/**
 * One SARIF log holding one run: the first run's tool, every rule once (by id) and
 * every result. A result keeps its ruleId and loses its ruleIndex, which pointed
 * into its own file's list of rules. A rule's help text is the first image's, as
 * Trivy itself does for one advisory in two packages of one image; each result's
 * message names its own package and versions.
 *
 * @param {Log[]} logs
 * @param {string} category
 * @returns {Log}
 */
export function mergeSarif(logs, category) {
  const runs = logs.flatMap((log) => log.runs);
  const first = runs[0];
  if (!first) throw new Error("There is no SARIF run to merge.");
  /** @type {Map<string, Rule>} */
  const rules = new Map();
  /** @type {Result[]} */
  const results = [];
  for (const run of runs) {
    for (const rule of run.tool.driver.rules ?? []) {
      if (!rules.has(rule.id)) rules.set(rule.id, rule);
    }
    for (const result of run.results ?? []) {
      const kept = { ...result };
      delete kept.ruleIndex;
      results.push(kept);
    }
  }
  return {
    version: logs[0]?.version ?? "2.1.0",
    ...(logs[0]?.$schema ? { $schema: logs[0].$schema } : {}),
    runs: [
      {
        ...first,
        tool: {
          ...first.tool,
          driver: { ...first.tool.driver, rules: [...rules.values()] },
        },
        results,
        automationDetails: { id: `${category}/` },
      },
    ],
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [folder, category, out] = process.argv.slice(2);
  if (!folder || !category || !out) {
    throw new Error("Usage: merge-sarif.mjs <folder> <category> <out file>");
  }
  const files = readdirSync(folder)
    .filter((name) => name.endsWith(".sarif"))
    .sort();
  /** @type {Log[]} */
  const logs = files.map(
    (name) =>
      /** @type {Log} */ (
        JSON.parse(readFileSync(path.join(folder, name), "utf8"))
      ),
  );
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(mergeSarif(logs, category)));
  console.log(`Merged ${files.length} report(s) into ${out} as ${category}.`);
}
