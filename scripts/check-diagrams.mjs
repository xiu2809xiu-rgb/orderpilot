// Tells a stale diagram without a browser: every Mermaid source needs an SVG
// whose first line carries the hash of that source, and every SVG needs a source.
// CI runs this in the verify job (ADR 0103).
//
// The data model sources are the one soft case. They are generated from the
// Prisma schema, which teammates change often, so a schema change that did not
// regenerate them is a warning, not a failure: nobody needs the diagram tools to
// merge a migration.
//
// Usage:
//   node scripts/check-diagrams.mjs

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { generateAll, SCHEMA_DIR } from "./diagrams/prisma-erd.mjs";
import { sourceHash } from "./diagrams/stamp.mjs";
import { report } from "./lib/report.mjs";

const SRC = "docs/diagrams/src";
const DIAGRAMS = "docs/diagrams";
const STAMP = /^<!-- source-sha256: ([0-9a-f]{64}) -->/;

/**
 * @param {string} dir
 * @param {string} extension
 * @returns {string[]} base names, sorted
 */
function namesIn(dir, extension) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(extension))
    .map((file) => file.slice(0, -extension.length))
    .sort();
}

/**
 * @param {string} root
 * @returns {Promise<{ errors: string[], warnings: string[], count: number }>}
 */
export async function checkDiagrams(root) {
  const errors = [];
  const warnings = [];
  const sources = namesIn(join(root, SRC), ".mmd");
  const svgs = namesIn(join(root, DIAGRAMS), ".svg");
  for (const name of sources) {
    if (!svgs.includes(name)) {
      errors.push(`${SRC}/${name}.mmd has no ${DIAGRAMS}/${name}.svg`);
      continue;
    }
    const svg = readFileSync(join(root, DIAGRAMS, `${name}.svg`), "utf8");
    const stamp = STAMP.exec(svg)?.[1];
    const source = readFileSync(join(root, SRC, `${name}.mmd`), "utf8");
    if (stamp === undefined) {
      errors.push(
        `${DIAGRAMS}/${name}.svg has no source-sha256 stamp on its first line`,
      );
    } else if (stamp !== sourceHash(source)) {
      errors.push(
        `${DIAGRAMS}/${name}.svg is stale: ${SRC}/${name}.mmd changed since it was rendered`,
      );
    }
  }
  for (const name of svgs) {
    if (!sources.includes(name)) {
      errors.push(`${DIAGRAMS}/${name}.svg has no ${SRC}/${name}.mmd`);
    }
  }
  const schemaDir = join(root, SCHEMA_DIR);
  if (existsSync(schemaDir)) {
    const generated = generateAll(schemaDir);
    for (const [file, text] of generated) {
      const path = join(root, SRC, file);
      const committed = existsSync(path) ? readFileSync(path, "utf8") : null;
      if (committed === null || committed.replace(/\r\n/g, "\n") !== text) {
        warnings.push(`${SRC}/${file} no longer matches the Prisma schema`);
      }
    }
  }
  return { errors, warnings, count: sources.length };
}

const ADVICE = [
  "Render again, then commit the sources and the SVG files together:",
  "  pnpm --dir tools/diagrams install --frozen-lockfile",
  "  pnpm diagrams",
].join("\n");

/**
 * @param {string} [root]
 * @returns {Promise<number>} the exit code
 */
export async function main(root = process.cwd()) {
  const { errors, warnings, count } = await checkDiagrams(root);
  if (warnings.length > 0) {
    console.warn(
      `diagrams:check: ${warnings.length} warning(s), which do not fail the check.`,
    );
    for (const warning of warnings) console.warn(`  ${warning}`);
    console.warn(
      "The schema changed after the data model was drawn. Run: pnpm diagrams",
    );
  }
  const code = report("diagrams:check", errors, ADVICE);
  if (code === 0) {
    console.log(
      `diagrams:check: all ${count} diagram sources have a current SVG.`,
    );
  }
  return code;
}

if (import.meta.main) {
  process.exitCode = await main();
}
