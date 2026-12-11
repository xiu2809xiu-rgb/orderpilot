import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The browser draws with the pdf.js that measured the boxes: the API reads the
 * text of a PDF with its pin, and the web draws the page with its own. Two
 * versions would put an outline where the browser does not draw the text.
 */
const PIN = /^\d+\.\d+\.\d+$/;

function pinOf(manifestPath) {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  return manifest.dependencies?.["pdfjs-dist"];
}

/** What is wrong with the two pins, in words; an empty list when they agree. */
export function pinProblems(web, api) {
  const problems = [];
  if (web === undefined) problems.push("the web does not depend on pdfjs-dist");
  if (api === undefined) problems.push("the API does not depend on pdfjs-dist");
  if (web !== undefined && !PIN.test(web)) {
    problems.push(`the web's pin ${web} is not an exact version`);
  }
  if (api !== undefined && !PIN.test(api)) {
    problems.push(`the API's pin ${api} is not an exact version`);
  }
  if (web !== undefined && api !== undefined && web !== api) {
    problems.push(`the web pins ${web} and the API pins ${api}`);
  }
  return problems;
}

describe("the pdfjs-dist pin", () => {
  it("is the same exact version in the web and in the API", () => {
    const apps = path.join(import.meta.dirname, "../..");
    const web = pinOf(path.join(apps, "web/package.json"));
    const api = pinOf(path.join(apps, "api/package.json"));
    expect(pinProblems(web, api)).toEqual([]);
  });

  it("says when the two pins differ, when one is not exact and when one is missing", () => {
    expect(pinProblems("6.5.438", "6.5.438")).toEqual([]);
    expect(pinProblems("6.5.439", "6.5.438")).toEqual([
      "the web pins 6.5.439 and the API pins 6.5.438",
    ]);
    expect(pinProblems("^6.5.438", "6.5.438")).toEqual([
      "the web's pin ^6.5.438 is not an exact version",
      "the web pins ^6.5.438 and the API pins 6.5.438",
    ]);
    expect(pinProblems("6.5.438", "~6.5.438")).toContain(
      "the API's pin ~6.5.438 is not an exact version",
    );
    expect(pinProblems(undefined, "6.5.438")).toEqual([
      "the web does not depend on pdfjs-dist",
    ]);
  });
});
