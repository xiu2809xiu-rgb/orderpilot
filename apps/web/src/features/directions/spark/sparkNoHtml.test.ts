import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Every source file of Spark that draws or reads: tests and CSS are not code that can write HTML. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/u.test(entry.name) && !/\.test\.tsx?$/u.test(entry.name)
      ? [path]
      : [];
  });
}

// A source check, beside the ESLint rule of the same folder: neither is proof
// alone, and no dependency here draws markdown (the parser is sparkMarkdown.ts).
describe("Spark's code never writes HTML", () => {
  const files = sources(import.meta.dirname);

  it("looks at the files it should", () => {
    expect(files.length).toBeGreaterThan(30);
    expect(files.some((file) => file.endsWith("SparkRichText.tsx"))).toBe(true);
  });

  it.each([
    "dangerouslySetInnerHTML",
    "innerHTML",
    "outerHTML",
    "insertAdjacentHTML",
  ])("has no %s", (word) => {
    const found = files.filter((file) =>
      readFileSync(file, "utf8").includes(word),
    );
    expect(found).toEqual([]);
  });
});
