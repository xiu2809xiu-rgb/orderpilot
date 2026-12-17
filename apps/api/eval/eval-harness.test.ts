import { mkdtempSync, copyFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  AccuracyGate,
  figuresOf,
  type CaseResult,
  type ScoredCase,
} from "./accuracy-report.js";
import { AccuracyScorer } from "./accuracy-scorer.js";
import {
  DEMO_POS,
  EVAL_FOLDERS,
  assertAllowedPath,
  expectationOf,
  isAllowedPath,
  loadCases,
} from "./eval-catalogue.js";
import { parseApp, resultsFromApp } from "./app-results.js";
import { resultsOf } from "./results-reader.js";
import { MockExtractor } from "./mock-extractor.js";
import { renderReport } from "./report-text.js";

// The harness end to end on the documents that are committed, with no promptfoo
// and no hold-out folder: the demo POs and the Chromium-printed one. The figures
// are pinned, so a change to the rule reader shows up here as a diff, and a
// reader that gets worse fails the gate (ADR 0093).

const extractor = new MockExtractor();
const scorer = new AccuracyScorer();

async function scored(): Promise<ScoredCase[]> {
  const cases = loadCases().filter((c) => c.set !== "holdout");
  const out: ScoredCase[] = [];
  for (const c of cases) {
    const given = await extractor.extract(c.pdfPath);
    out.push({
      caseId: c.id,
      set: c.set,
      layout: c.layout,
      score: scorer.scoreDocument(c.truth, given),
    });
  }
  return out;
}

describe("the Mock AI on the committed POs", () => {
  it("misses only what the rule reader's tests list, and nothing at 0.9 confidence", async () => {
    const cases = await scored();
    expect(cases).toHaveLength(DEMO_POS.length + 1);
    const misses = cases.flatMap((c) =>
      c.score.fields
        .filter((f) => f.verdict !== "correct")
        .map((f) => `${c.caseId} ${f.id} ${f.verdict}`),
    );
    expect(misses.sort()).toEqual([
      "demo/po-letter-so-0119 billTo missed",
      "demo/po-letter-so-0119 buyerContact missed",
    ]);
    const all = figuresOf(cases);
    expect(all.wrongAtNinety).toBe(0);
    expect(all.inventedAtNinety).toBe(0);
    expect(all.critical.rate).toBe(1);
    expect(
      figuresOf(cases.filter((c) => c.set === "chromium")).fields.rate,
    ).toBe(1);
  }, 120_000);

  it("fails the gate when a reader that always gives the quantity of the first line is used", async () => {
    const cases = await scored();
    const broken: CaseResult[] = cases.map((c) => {
      const real = loadCases().find((k) => k.id === c.caseId);
      const given = (real?.truth ?? []).map((t) => ({
        id: t.id,
        value: t.id.startsWith("lines.quantity") ? "999" : t.value,
        confidence: 0.95,
      }));
      return {
        caseId: c.caseId,
        set: c.set,
        layout: c.layout,
        score: scorer.scoreDocument(real?.truth ?? [], given),
        error: null,
      };
    });
    const verdict = new AccuracyGate().check(broken, {
      ...expectationOf(loadCases()),
      caseIds: broken.map((b) => b.caseId),
      holdoutPerLayout: 0,
    });
    expect(verdict.pass).toBe(false);
    expect(verdict.failures.join(" ")).toMatch(
      /wrong values were given at 0.9/,
    );
  }, 120_000);

  it("writes a report that says it is a regression gate on the mock, and names the misses", async () => {
    const cases = await scored();
    const results: CaseResult[] = cases.map((c) => ({ ...c, error: null }));
    const { text } = renderReport({
      mode: "test",
      results,
      expected: {
        caseIds: cases.map((c) => c.caseId),
        holdoutPerLayout: 0,
        layouts: [],
      },
    });
    expect(text).toMatch(/not a measure of accuracy on real documents/);
    expect(text).toContain(
      "demo/po-letter-so-0119: billTo (missed), buyerContact (missed)",
    );
    expect(text).not.toMatch(/[\u2013\u2014]/);
  }, 120_000);
});

describe("the Chromium-printed PO", () => {
  const truthText = readFileSync(
    join(EVAL_FOLDERS.chromium, "synthetic-po-chromium.truth.json"),
    "utf8",
  );

  it("has a truth that was written by hand, and no generator's marks", () => {
    const truth = JSON.parse(truthText) as {
      source: string;
      fields: { id: string }[];
    };
    expect(truth.source).toMatch(/Written by hand/);
    // A generated truth carries each field's page and box. This one is the id and the value.
    expect(Object.keys(truth.fields[0] ?? {}).sort()).toEqual(["id", "value"]);
  });

  it("is a PDF that Chromium made, and its PO number is on no demo file", () => {
    expect(
      readFileSync(
        join(EVAL_FOLDERS.chromium, "synthetic-po-chromium.pdf"),
      ).toString("latin1"),
    ).toContain("Skia/PDF");
    const number =
      (
        JSON.parse(truthText) as { fields: { id: string; value: string }[] }
      ).fields.find((f) => f.id === "poNumber")?.value ?? "";
    expect(number).not.toBe("");
    for (const name of DEMO_POS) {
      expect(
        readFileSync(join(EVAL_FOLDERS.demo, `${name}.json`), "utf8"),
      ).not.toContain(number);
    }
  });

  it("is a row of its own, never inside the demo or hold-out figures", () => {
    const row = loadCases().find((c) => c.set === "chromium");
    expect(row?.layout).toBe("chromium");
  });
});

describe("the files the harness may read", () => {
  it("are inside the demo folder, the hold-out folder and the fixtures, and nothing else", () => {
    expect(isAllowedPath(join(EVAL_FOLDERS.demo, "po-table-so-0115.pdf"))).toBe(
      true,
    );
    expect(
      isAllowedPath(join(EVAL_FOLDERS.holdout, "holdout-po-boxed-so-0002.pdf")),
    ).toBe(true);
    for (const outside of [
      resolve(EVAL_FOLDERS.demo, "../../../../../samples/client-po.pdf"),
      resolve(EVAL_FOLDERS.demo, "nested/po.pdf"),
      join(EVAL_FOLDERS.demo, "..", "x.pdf"),
      EVAL_FOLDERS.demo,
      join(EVAL_FOLDERS.demo, "README.md"),
      join(EVAL_FOLDERS.demo, "page.html"),
      "C:/Windows/win.ini",
      "/etc/passwd",
    ]) {
      expect(isAllowedPath(outside), outside).toBe(false);
      expect(() => assertAllowedPath(outside)).toThrow(/Refused/);
    }
  });
});

describe("what promptfoo's results become", () => {
  const cases = loadCases();
  const id = cases[0]?.id ?? "";
  const output = async (caseId: string): Promise<string> => {
    const c = loadCases().find((k) => k.id === caseId);
    if (c === undefined) throw new Error("no case");
    const given = await extractor.extract(c.pdfPath);
    return JSON.stringify({
      caseId,
      set: c.set,
      layout: c.layout,
      score: scorer.scoreDocument(c.truth, given),
    });
  };
  const file = (rows: object[]): string =>
    JSON.stringify({ results: { results: rows } });

  it("reads a document that failed its assertion as scored, not as an error", async () => {
    const results = resultsOf(
      file([
        {
          vars: { caseId: id },
          failureReason: 1,
          error: "19 of 21 fields right",
          response: { output: await output(id) },
        },
      ]),
    );
    expect(results[0]?.error).toBeNull();
    expect(results[0]?.score).not.toBeNull();
  }, 60_000);

  it("reads a provider error as an error, with no score", () => {
    const results = resultsOf(
      file([
        {
          vars: { caseId: id },
          failureReason: 2,
          error: "boom",
          response: { error: "boom" },
        },
      ]),
    );
    expect(results[0]).toMatchObject({
      caseId: id,
      score: null,
      error: "boom",
    });
  });

  it("reads a missing output, text that is not JSON, and the output of another case as errors", async () => {
    const other = cases[1]?.id ?? "";
    const results = resultsOf(
      file([
        { vars: { caseId: id }, response: {} },
        { vars: { caseId: id }, response: { output: "not json" } },
        { vars: { caseId: id }, response: { output: await output(other) } },
      ]),
    );
    expect(results.map((r) => r.score)).toEqual([null, null, null]);
    expect(results.every((r) => r.error !== null)).toBe(true);
  }, 60_000);

  it("gives the gate nothing to pass when the file holds no results", () => {
    const results = resultsOf(file([]));
    expect(new AccuracyGate().check(results, expectationOf(cases)).pass).toBe(
      false,
    );
  });
});

describe("a PDF that has gone", () => {
  const folder = mkdtempSync(join(tmpdir(), "eval-gone-"));
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it("makes the extractor throw, and so an error case and a failed gate, never a missing row that passes", async () => {
    copyFileSync(
      join(EVAL_FOLDERS.demo, "po-table-so-0115.json"),
      join(folder, "po-table-so-0115.json"),
    );
    await expect(
      extractor.extract(join(folder, "po-table-so-0115.pdf")),
    ).rejects.toThrow();
  });
});

describe("what pnpm eval:app takes from a running app", () => {
  const demo = loadCases().find((c) => c.set === "demo");
  const given = (value: string) =>
    demo?.truth.map((t) => ({
      id: t.id,
      value: t.id === "poNumber" ? value : t.value,
      confidence: 0.95,
    })) ?? [];

  it("is scored by the same scorer: a right answer scores right, a wrong one scores wrong at 0.95", () => {
    const id = demo?.id ?? "";
    const [right, wrong] = resultsFromApp(
      JSON.stringify({
        asked: [],
        holdoutAsked: 0,
        results: [
          {
            caseId: id,
            error: null,
            fields: given(
              demo?.truth.find((t) => t.id === "poNumber")?.value ?? "",
            ),
          },
          { caseId: id, error: null, fields: given("WRONG-1") },
        ],
      }),
    );
    expect(right?.score?.documentCorrect).toBe(true);
    expect(
      wrong?.score?.fields.filter((f) => f.wrongAtNinety).map((f) => f.id),
    ).toEqual(["poNumber"]);
  });

  it("scores a document the app could not read as an error, and a case that is not ours as an error", () => {
    const [a, b] = resultsFromApp(
      JSON.stringify({
        asked: [],
        holdoutAsked: 0,
        results: [
          {
            caseId: demo?.id ?? "",
            error: "the document ended FAILED (ai_unavailable)",
            fields: [],
          },
          { caseId: "demo/not-a-case", error: null, fields: [] },
        ],
      }),
    );
    expect(a).toMatchObject({
      score: null,
      error: "the document ended FAILED (ai_unavailable)",
    });
    expect(b).toMatchObject({
      score: null,
      error: "not a case of the harness",
    });
  });
  it("fails the report when a document that was asked for is missing from the results", () => {
    const first = demo?.id ?? "";
    const json = JSON.stringify({
      asked: [first, "demo/dropped"],
      holdoutAsked: 0,
      results: [{ caseId: first, error: null, fields: [] }],
    });
    const { asked } = parseApp(json);
    const report = renderReport({
      mode: "test",
      results: resultsFromApp(json),
      appMode: true,
      expected: { caseIds: asked, holdoutPerLayout: 0, layouts: [] },
    });
    expect(report.pass).toBe(false);
  });

  it("says in the report when the hold-out is not included", () => {
    const { text } = renderReport({
      mode: "test",
      results: [],
      appMode: true,
      note: "Measured on 6 documents. The hold-out is not included.",
      expected: { caseIds: [], holdoutPerLayout: 0, layouts: [] },
    });
    expect(text).toContain("The hold-out is not included.");
    expect(text).toContain("# Extraction accuracy:");
  });
});
