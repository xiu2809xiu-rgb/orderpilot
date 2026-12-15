import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { importsOf } from "../../../../../test/support/imports-of.js";

// The rules read a model's answer and the text of a page, and decide how far to
// trust a value. They are pure: they reach only zod, the shared package, the
// types of the text layer and each other. So nothing a model says can reach a
// database, the network, a clock or the environment through them, and a new
// import fails this test until a person has decided otherwise.

const FOLDER = dirname(fileURLToPath(import.meta.url));

const sourceFiles = (): string[] =>
  readdirSync(FOLDER).filter(
    (name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
  );

const OUTSIDE = new Set(["zod", "@orderpilot/shared", "../text-layer.js"]);

/** Every import of a source that the folder may not make, with the reason. */
function importViolationsIn(
  source: string,
  own: ReadonlySet<string>,
): string[] {
  return importsOf(source).flatMap((specifier) => {
    if (OUTSIDE.has(specifier)) return [];
    if (specifier.startsWith("./") && own.has(specifier.slice(2))) return [];
    return [specifier];
  });
}

/** The call forms of a clock, randomness, the environment, a console and the network. */
const FORBIDDEN: readonly { name: string; pattern: RegExp }[] = [
  { name: "new Date(", pattern: /\bnew Date\(/ },
  { name: "Date.now(", pattern: /\bDate\.now\(/ },
  { name: "Date.parse(", pattern: /\bDate\.parse\(/ },
  { name: "Math.random(", pattern: /\bMath\.random\(/ },
  { name: "process.env", pattern: /\bprocess\.env\b/ },
  { name: "console.", pattern: /\bconsole\./ },
  { name: "fetch(", pattern: /\bfetch\(/ },
];

const withoutComments = (source: string): string =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\"'`])\/\/[^\n]*/g, "$1");

const callsIn = (source: string): string[] => {
  const code = withoutComments(source);
  return FORBIDDEN.filter(({ pattern }) => pattern.test(code)).map(
    ({ name }) => name,
  );
};

describe("the import allow-list of the extraction rules", () => {
  const files = sourceFiles();
  const own = new Set(files.map((name) => name.replace(/\.ts$/, ".js")));
  const read = (name: string): string =>
    readFileSync(join(FOLDER, name), "utf8");

  it("reads the files of the folder, so the check is not empty", () => {
    expect(files.length).toBeGreaterThanOrEqual(15);
    expect(files).toEqual(
      expect.arrayContaining([
        "po-extraction.ts",
        "evidence-verifier.ts",
        "confidence-scorer.ts",
        "po-prompt.ts",
        "text-match.ts",
      ]),
    );
  });

  it("imports only zod, the shared package, the text-layer types and the folder's own files", () => {
    for (const name of files) {
      expect(importViolationsIn(read(name), own), name).toEqual([]);
    }
  });

  it("calls no clock, randomness, environment, console or network", () => {
    for (const name of files) {
      expect(callsIn(read(name)), name).toEqual([]);
    }
  });

  it("flags a planted import of ../../../../database/database.js and of node:crypto, and a planted Date.now(), and not one in a comment", () => {
    const planted = [
      'import { Database } from "../../../../database/database.js";',
      'import { randomUUID } from "node:crypto";',
      'import { PoPromptRenderer } from "./po-prompt.js";',
      "export const at = Date.now();",
    ].join("\n");
    expect(importViolationsIn(planted, own)).toEqual([
      "../../../../database/database.js",
      "node:crypto",
    ]);
    expect(callsIn(planted)).toEqual(["Date.now("]);
    const commented = [
      "// new Date( and Date.now( and console.log( and fetch( in a line comment",
      "/* Math.random( and process.env in a block comment */",
      "export const poDate = readDate(printed);",
    ].join("\n");
    expect(callsIn(commented)).toEqual([]);
    expect(
      callsIn(
        [
          "const a = new Date(0);",
          "const b = Math.random();",
          "const c = process.env.HOME;",
          "console.log(a);",
          "void fetch(url);",
          "const d = Date.parse(x);",
        ].join("\n"),
      ),
    ).toEqual([
      "new Date(",
      "Date.parse(",
      "Math.random(",
      "process.env",
      "console.",
      "fetch(",
    ]);
  });
});
