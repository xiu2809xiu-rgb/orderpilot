import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { activePdf, plainPdf } from "../../../../test/support/pdf-fixtures.js";

interface Loaded {
  numPages: number;
}
interface LoadingTask {
  promise: Promise<Loaded>;
  destroy: () => Promise<void>;
}

/**
 * What the check finds in a file, with the structure scan not run at all, so
 * that a finding can only come from what pdf.js itself reports.
 */
async function findingsOf(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as {
    getDocument: (options: Record<string, unknown>) => LoadingTask;
  };
  const check = (await import(
    pathToFileURL(resolve(import.meta.dirname, "pdf-active-content.mjs")).href
  )) as {
    pdfjsFindings: (pdf: Loaded, pageCount: number) => Promise<string[]>;
  };
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    return await check.pdfjsFindings(pdf, pdf.numPages);
  } finally {
    await task.destroy();
  }
}

describe("pdfjsFindings: what pdf.js itself reports", () => {
  // pdf.js 6.5.438 builds a widget's actions as a Map, which an Object.keys
  // check reads as empty.
  it("finds the additional actions of a form field, which pdf.js reports as a Map of actions", async () => {
    const found = await findingsOf(await activePdf("widget-javascript"));
    expect(found).toContain("additional_actions");
  }, 60_000);

  it("finds nothing in a file with no active content", async () => {
    expect(await findingsOf(await plainPdf())).toEqual([]);
  }, 60_000);
});
