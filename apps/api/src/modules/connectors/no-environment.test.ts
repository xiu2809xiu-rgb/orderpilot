import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL(".", import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return path.endsWith(".ts") && !path.endsWith(".test.ts") ? [path] : [];
  });
}

/** Ways to reach the environment. Plain `includes` checks: no RegExp from a string. */
const forbidden = [
  "process.env",
  "process['env']",
  'process["env"]',
  "process[`env`]",
  "import.meta.env",
  "loadEnvFiles",
  "Object.keys(process)",
  "Object.entries(process)",
  "= process;",
  "= process,",
  'from "node:process"',
  "from 'node:process'",
  'from "process"',
  "config/env",
];

describe("connectors read no environment", () => {
  const files = sources(root);

  it("looks at the source files of the module", () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it("names no way to the environment in any source file", () => {
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const pattern of forbidden)
        expect(text.includes(pattern), `${file} holds ${pattern}`).toBe(false);
    }
  });

  it("catches destructuring the environment out of process", () => {
    // The check itself, shown on a sample, so a weak pattern list cannot pass silently.
    const sample = "const { env } = process;";
    expect(forbidden.some((p) => sample.includes(p))).toBe(true);
    expect(forbidden.some((p) => 'process["env"].X'.includes(p))).toBe(true);
  });
});
