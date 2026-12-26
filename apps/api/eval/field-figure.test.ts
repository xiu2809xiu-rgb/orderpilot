import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  generateHoldoutFiles,
  generateHoldoutTypeFiles,
} from "../../../packages/synthetic-documents/src/holdout.js";
import {
  figuresOf,
  type CaseResult,
  type ScoredCase,
} from "./accuracy-report.js";
import { AccuracyScorer } from "./accuracy-scorer.js";
import { EVAL_FOLDERS, expectationOf, loadCases } from "./eval-catalogue.js";
import { MockExtractor } from "./mock-extractor.js";
import { renderReport } from "./report-text.js";

// The figure of the fields, pinned. Another story adds a second scored set, the
// type of each document, and its promise is that the field figure does not move
// (ADR 0093). The numbers here were measured with `pnpm eval` on main (e20b05e4),
// 46 documents and 984 fields, and the golden text is that run's report byte for
// byte. They are not copied from the ADR.

const GOLDEN = readFileSync(
  join(import.meta.dirname, "golden/field-report.golden.txt"),
  "utf8",
);

describe("the figure of the fields", () => {
  const folder = mkdtempSync(join(tmpdir(), "eval-field-figure-"));
  const folders = { ...EVAL_FOLDERS, holdout: folder };
  let results: CaseResult[] = [];

  beforeAll(async () => {
    // The hold-out PIs, packing lists and invoices of the type figure sit in
    // the same folder, as in pnpm eval. The field figure must not see them.
    const files = [
      ...(await generateHoldoutFiles()),
      ...(await generateHoldoutTypeFiles()),
    ];
    for (const file of files) {
      writeFileSync(join(folder, file.name), file.bytes);
    }
    const extractor = new MockExtractor();
    const scorer = new AccuracyScorer();
    for (const c of loadCases(folders)) {
      const given = await extractor.extract(c.pdfPath);
      results.push({
        caseId: c.id,
        set: c.set,
        layout: c.layout,
        score: scorer.scoreDocument(c.truth, given),
        error: null,
      });
    }
  }, 300_000);

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
    results = [];
  });

  it("is 46 documents and 984 fields, as measured with pnpm eval on main", () => {
    const scored: ScoredCase[] = results.flatMap((r) =>
      r.score === null
        ? []
        : [{ caseId: r.caseId, set: r.set, layout: r.layout, score: r.score }],
    );
    const all = figuresOf(scored);
    expect(all.documents).toBe(46);
    expect(all.fields.total).toBe(984);
    expect(all.fields.correct).toBe(973);
  });

  it("is reported in the very words of main's report", () => {
    const { text, pass } = renderReport({
      mode: "Mock AI on the demo, hold-out and Chromium POs",
      results,
      expected: expectationOf(loadCases(folders)),
    });
    expect(pass).toBe(true);
    expect(text).toBe(GOLDEN);
  });

  it("lists the same 46 cases for pnpm eval:app (cases-json), in the same order", () => {
    // cases-json prints these four keys of each case, in this order.
    const listed = JSON.stringify(
      loadCases(folders).map((c) => ({
        id: c.id,
        set: c.set,
        layout: c.layout,
        pdfName: c.pdfPath.split(/[\\/]/).at(-1),
      })),
    );
    expect(loadCases(folders)).toHaveLength(46);
    expect(createHash("sha256").update(listed).digest("hex")).toBe(
      "cc4b6e90510aeb8b4d528b1b77800d7436ce8d5da22aa583daf4ba847077129f",
    );
  });
});
