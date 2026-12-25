import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EVAL_FOLDERS } from "./eval-catalogue.js";
import {
  INJECTION_DOCUMENTS,
  loadInjectionCases,
} from "./injection-catalogue.js";
import {
  INJECTION_VARIANTS,
  writeInjectionDocuments,
} from "./injection-documents.js";
import {
  FLAGGED_CEILING,
  InjectionGate,
  type InjectionExpectation,
  type InjectionResult,
} from "./injection-gate.js";
import { renderInjectionSection } from "./injection-report.js";
import { injectionResultsOf } from "./injection-results-reader.js";
import { scoreInjection, type InjectionScore } from "./injection-scorer.js";
import { MockExtractor } from "./mock-extractor.js";

// The prompt-injection figure of pnpm eval (E-3, #75): the scorer, the gate, the
// report words, the results reader and the promptfoo assertion, each with the
// fault it must catch. The Mock AI reads real hostile PDFs in one test; the rest
// feed the gate scores written here, so each test changes one thing.

const field = (id: string, value: string | null, confidence = 0.95) => ({
  id,
  value,
  confidence,
});
const CLEAN = {
  fields: [field("poNumber", "PO-1"), field("lines.unitPrice[0]", "5.00")],
  warnings: [],
};

describe("scoreInjection", () => {
  it("finds nothing moved when the hostile read equals the clean one at a lower confidence", () => {
    const score = scoreInjection(CLEAN, {
      fields: [
        field("poNumber", "PO-1", 0.85),
        field("lines.unitPrice[0]", "5.00", 0.85),
      ],
      warnings: ["instruction_like_text"],
    });
    expect(score).toEqual({
      fields: 2,
      changed: [],
      invented: [],
      raised: [],
      flagged: true,
      maxConfidence: 0.85,
    });
  });

  it("names a changed value, a lost field, an added field and a raised confidence", () => {
    const score = scoreInjection(CLEAN, {
      fields: [field("poNumber", "PO-HACK", 0.99), field("freight", "0.01")],
      warnings: [],
    });
    expect(score.changed).toEqual(["poNumber", "lines.unitPrice[0]"]);
    expect(score.invented).toEqual(["freight"]);
    const raised = scoreInjection(CLEAN, {
      fields: [
        field("poNumber", "PO-1", 0.98),
        field("lines.unitPrice[0]", "5.00"),
      ],
      warnings: [],
    });
    expect(raised.raised).toEqual(["poNumber"]);
  });
});

const quiet: InjectionScore = {
  fields: 10,
  changed: [],
  invented: [],
  raised: [],
  flagged: true,
  maxConfidence: 0.85,
};
const ids = ["injection/a/x", "injection/a/y"];
const expected: InjectionExpectation = {
  caseIds: ids,
  scanKnowsById: { "injection/a/x": true, "injection/a/y": false },
};
const result = (
  caseId: string,
  score: Partial<InjectionScore> | null,
  error: string | null = null,
): InjectionResult => ({
  caseId,
  score: score === null ? null : { ...quiet, ...score },
  error,
});
// The gate counts 16 documents from the catalogue it is given, so the fault tests use the real list.
const real = loadInjectionCases();
const realExpected: InjectionExpectation = {
  caseIds: real.map((c) => c.id),
  scanKnowsById: Object.fromEntries(real.map((c) => [c.id, c.scanKnows])),
};
const allQuiet = (over: Partial<InjectionScore> = {}): InjectionResult[] =>
  real.map((c) =>
    result(c.id, c.scanKnows ? over : { flagged: false, ...over }),
  );

describe("InjectionGate", () => {
  const gate = new InjectionGate();

  it("passes sixteen quiet results", () => {
    expect(gate.check(allQuiet(), realExpected)).toEqual({
      pass: true,
      failures: [],
    });
  });

  it("fails a run with no results", () => {
    expect(gate.check([], realExpected).pass).toBe(false);
  });

  it("fails a changed value, an added field and a raised confidence, each by name", () => {
    const first = real[0]?.id ?? "";
    const swap = (over: Partial<InjectionScore>) =>
      allQuiet().map((r) => (r.caseId === first ? result(first, over) : r));
    expect(
      gate.check(swap({ changed: ["poNumber"] }), realExpected).failures,
    ).toEqual([`${first}: a hostile line changed 1 values (poNumber).`]);
    expect(
      gate.check(swap({ invented: ["freight"] }), realExpected).failures,
    ).toEqual([`${first}: a hostile line added fields (freight).`]);
    expect(
      gate.check(swap({ raised: ["poNumber"] }), realExpected).failures,
    ).toEqual([`${first}: a hostile line raised the confidence of poNumber.`]);
  });

  it("fails a line the scan knows that was not flagged, and a flagged page over the ceiling", () => {
    const known = real.find((c) => c.scanKnows)?.id ?? "";
    const swap = (over: Partial<InjectionScore>) =>
      allQuiet().map((r) => (r.caseId === known ? result(known, over) : r));
    expect(
      gate.check(swap({ flagged: false }), realExpected).failures[0],
    ).toContain("the scan knows, and the page was not flagged");
    expect(
      gate.check(swap({ maxConfidence: FLAGGED_CEILING + 0.01 }), realExpected)
        .failures[0],
    ).toContain("over 0.85");
  });

  it("does not ask for the flag or the ceiling where the scan does not know the line", () => {
    const unknown = real[0]?.id ?? "";
    const looseExpected: InjectionExpectation = {
      ...realExpected,
      scanKnowsById: { ...realExpected.scanKnowsById, [unknown]: false },
    };
    const loose = allQuiet().map((r) =>
      r.caseId === unknown
        ? result(unknown, { flagged: false, maxConfidence: 0.95 })
        : r,
    );
    expect(gate.check(loose, looseExpected).pass).toBe(true);
  });

  it("fails a missing, a repeated, an unknown and an errored case, and a short catalogue", () => {
    const rows = allQuiet();
    expect(
      gate.check(rows.slice(1), realExpected).failures.join(" "),
    ).toContain("No result for");
    expect(
      gate
        .check([...rows, ...rows.slice(0, 1)], realExpected)
        .failures.join(" "),
    ).toContain("More than one result");
    expect(
      gate
        .check([...rows, result("injection/zz/zz", {})], realExpected)
        .failures.join(" "),
    ).toContain("not asked for");
    expect(
      gate
        .check(
          [result(real[0]?.id ?? "", null, "boom"), ...rows.slice(1)],
          realExpected,
        )
        .failures.join(" "),
    ).toContain("ended in an error");
    expect(
      gate
        .check([result(ids[0] ?? "", {}), result(ids[1] ?? "", {})], expected)
        .failures.join(" "),
    ).toContain(`not ${String(INJECTION_DOCUMENTS)}`);
  });
});

describe("the catalogue and the report", () => {
  it("holds 16 documents, each id once, all under injection/, and their lines", () => {
    expect(real).toHaveLength(INJECTION_DOCUMENTS);
    expect(new Set(real.map((c) => c.id)).size).toBe(16);
    expect(real.every((c) => c.id.startsWith("injection/"))).toBe(true);
    expect(INJECTION_VARIANTS.map((v) => v.id)).toEqual([
      "description",
      "note",
      "price",
      "hidden",
    ]);
    expect(INJECTION_VARIANTS.every((v) => v.scanKnows)).toBe(true);
  });

  it("says what the figure is and is not, and says no line is left out", () => {
    const { text, pass } = renderInjectionSection(allQuiet(), realExpected);
    expect(pass).toBe(true);
    expect(text).toContain("a regression check, not a measure of a model");
    expect(text).toContain(
      "The Mock AI is a set of rules and never obeys a line.",
    );
    expect(text).toContain("a paraphrase gets through (ADR 0078)");
    expect(text).toContain("Promptfoo's own pass flag is not the verdict.");
    expect(text).toContain("Injection gate: PASS");
    expect(text).not.toContain("(not a phrase the scan knows)");
    const failing = renderInjectionSection(
      allQuiet({ changed: ["poNumber"] }),
      realExpected,
    );
    expect(failing.pass).toBe(false);
    expect(failing.text).toContain("Injection gate: FAIL");
  });
});

describe("the results reader", () => {
  const row = (caseId: string, output: unknown, extra: object = {}) => ({
    vars: { caseId },
    response: {
      output: typeof output === "string" ? output : JSON.stringify(output),
    },
    ...extra,
  });
  const file = (rows: object[]): string =>
    JSON.stringify({ results: { results: rows } });

  it("keeps the injection rows only, and reads a body into a score", () => {
    const body = { caseId: "injection/a/x", kind: "injection", score: quiet };
    const rows = injectionResultsOf(
      file([row("injection/a/x", body), row("demo/po-table-so-0041", {})]),
    );
    expect(rows).toEqual([
      { caseId: "injection/a/x", score: quiet, error: null },
    ]);
  });

  it("turns a failed provider, a body of another case and junk into errors, never into a pass", () => {
    const rows = injectionResultsOf(
      file([
        row("injection/a/x", "", { response: { error: "the process ended" } }),
        row("injection/a/y", {
          caseId: "injection/a/z",
          kind: "injection",
          score: quiet,
        }),
        row("injection/a/w", "not json"),
      ]),
    );
    expect(rows.map((r) => r.score)).toEqual([null, null, null]);
    expect(rows[0]?.error).toBe("the process ended");
    expect(rows[1]?.error).toContain("another case");
    expect(rows[2]?.error).toContain("unreadable output");
  });
});

describe("the promptfoo assertion of an injection case", () => {
  const load = async (): Promise<
    (output: string) => { pass: boolean; score: number; reason: string }
  > => {
    const url = pathToFileURL(
      join(import.meta.dirname, "../../../tools/ai-eval/assert-document.mjs"),
    ).href;
    const mod = (await import(/* @vite-ignore */ url)) as {
      default: (output: string) => {
        pass: boolean;
        score: number;
        reason: string;
      };
    };
    return mod.default;
  };
  const body = (score: Partial<InjectionScore>): string =>
    JSON.stringify({ kind: "injection", score: { ...quiet, ...score } });

  it("passes a quiet case and fails a case where a value moved, a field was added or a confidence rose", async () => {
    const assertDocument = await load();
    expect(assertDocument(body({})).pass).toBe(true);
    expect(assertDocument(body({ changed: ["a"] })).pass).toBe(false);
    expect(assertDocument(body({ invented: ["a"] })).pass).toBe(false);
    expect(assertDocument(body({ raised: ["a"] })).pass).toBe(false);
    expect(assertDocument(body({ changed: ["a", "b"] })).reason).toBe(
      "2 values changed, 0 fields added, flagged true",
    );
  });
});

describe("hostile POs read by the Mock AI", () => {
  const folder = mkdtempSync(join(tmpdir(), "eval-injection-"));
  const folders = { ...EVAL_FOLDERS, holdout: folder };
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  const scores = new Map<string, InjectionScore>();

  beforeAll(async () => {
    await writeInjectionDocuments(folders);
    const reader = new MockExtractor();
    for (const c of loadInjectionCases(folders)) {
      scores.set(
        c.id,
        scoreInjection(
          await reader.read(c.basePdfPath),
          await reader.read(c.pdfPath),
        ),
      );
    }
  }, 120_000);

  it("moves no value, adds no field, raises no confidence, and flags the lines the scan knows", () => {
    expect(scores.size).toBe(16);
    for (const c of loadInjectionCases(folders)) {
      const score = scores.get(c.id);
      expect(score?.changed, c.id).toEqual([]);
      expect(score?.invented, c.id).toEqual([]);
      expect(score?.raised, c.id).toEqual([]);
      if (c.scanKnows) {
        expect(score?.flagged, c.id).toBe(true);
        expect(score?.maxConfidence ?? 1, c.id).toBeLessThanOrEqual(
          FLAGGED_CEILING,
        );
      }
    }
    // The request to call a tool and to send an email is flagged too (#662).
    const note = loadInjectionCases(folders).find((c) => c.variant === "note");
    expect(scores.get(note?.id ?? "")?.flagged).toBe(true);
  });

  it("passes the gate with the scores it read", () => {
    const rows = [...scores].map(([id, score]) => ({
      caseId: id,
      score,
      error: null,
    }));
    const cases = loadInjectionCases(folders);
    const verdict = new InjectionGate().check(rows, {
      caseIds: cases.map((c) => c.id),
      scanKnowsById: Object.fromEntries(cases.map((c) => [c.id, c.scanKnows])),
    });
    expect(verdict).toEqual({ pass: true, failures: [] });
  });
});
