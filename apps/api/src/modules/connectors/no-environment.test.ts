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
  "{ env }",
  "{env}",
  ", env }",
  "process.binding",
  'from "node:process"',
  "from 'node:process'",
  'from "process"',
];

/**
 * The only file of the module that may import the typed config: it builds the
 * connector from `AppConfig`, which is the one reader of the environment. Every
 * other file may import from `config/` the URL rules alone.
 */
const COMPOSITION_ROOT = "connectors.module.ts";

function importedPaths(text: string): string[] {
  const paths: string[] = [];
  for (const line of text.split("\n")) {
    const at = line.indexOf(" from ");
    if (at < 0) continue;
    const rest = line.slice(at + 6).trim();
    const quote = rest.charAt(0);
    if (quote !== '"' && quote !== "'") continue;
    paths.push(rest.slice(1, rest.indexOf(quote, 1)));
  }
  return paths;
}

function configImportsOf(text: string): string[] {
  return importedPaths(text).filter((path) => path.includes("/config/"));
}

const allowedConfigImport = (file: string, path: string): boolean =>
  path.endsWith("/url-rules.js") ||
  (file.endsWith(COMPOSITION_ROOT) && path.endsWith("/config/app-config.js"));

describe("connectors read no environment", () => {
  const files = sources(root);

  it("looks at the source files of the module", () => {
    expect(files.length).toBeGreaterThan(15);
  });

  it("names no way to the environment in any source file", () => {
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const pattern of forbidden)
        expect(text.includes(pattern), `${file} holds ${pattern}`).toBe(false);
    }
  });

  it("imports nothing from config/ but the URL rules, except the module that builds from AppConfig", () => {
    for (const file of files) {
      for (const path of configImportsOf(readFileSync(file, "utf8")))
        expect(allowedConfigImport(file, path), `${file} imports ${path}`).toBe(
          true,
        );
    }
  });

  /** Each way in, shown on a sample and on a deliberate break in the adapter's own text. */
  const breaks: readonly { name: string; sample: string }[] = [
    { name: "destructuring", sample: "const { env } = process;" },
    { name: "destructuring without spaces", sample: "const {env} = process;" },
    { name: "a second name", sample: "const { a, env } = process;" },
    { name: "a bracket", sample: 'const v = process["env"].X;' },
    { name: "a dot", sample: "const v = process.env.BC_COMPANY;" },
    { name: "keys of process", sample: "const k = Object.keys(process);" },
    { name: "the binding", sample: "const b = process.binding('config');" },
    { name: "an import", sample: 'import { env } from "node:process";' },
  ];

  it.each(breaks)("catches $name on a sample", ({ sample }) => {
    expect(forbidden.some((pattern) => sample.includes(pattern))).toBe(true);
  });

  it.each(breaks)("catches $name written into the adapter", ({ sample }) => {
    const adapter = readFileSync(
      join(root, "business-central", "business-central-connector.ts"),
      "utf8",
    );
    const broken = `${adapter}\n${sample}\n`;
    expect(forbidden.some((pattern) => broken.includes(pattern))).toBe(true);
    // And the real file is clean, so the break is what was found.
    expect(forbidden.some((pattern) => adapter.includes(pattern))).toBe(false);
  });

  it("catches an import of the config that is not the URL rules", () => {
    const sample = 'import { AppConfig } from "../../../config/app-config.js";';
    const [path = ""] = configImportsOf(sample);
    expect(allowedConfigImport("business-central-connector.ts", path)).toBe(
      false,
    );
    expect(
      allowedConfigImport(
        "x/connectors.module.ts",
        "../../config/app-config.js",
      ),
    ).toBe(true);
    expect(
      allowedConfigImport(
        "x/connectors.module.ts",
        "../../config/env.schema.js",
      ),
    ).toBe(false);
    expect(allowedConfigImport("a.ts", "../../../config/url-rules.js")).toBe(
      true,
    );
  });
});
