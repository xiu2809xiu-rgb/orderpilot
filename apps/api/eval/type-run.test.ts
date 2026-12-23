import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  generateHoldoutFiles,
  generateHoldoutTypeFiles,
} from "../../../packages/synthetic-documents/src/holdout.js";
import { AccuracyScorer } from "./accuracy-scorer.js";
import { EVAL_FOLDERS, loadCases } from "./eval-catalogue.js";
import { runGate } from "./eval-gate.js";
import { MockClassifier } from "./mock-classifier.js";
import { MockExtractor } from "./mock-extractor.js";
import { resultsOf } from "./results-reader.js";
import { loadTypeCases } from "./type-catalogue.js";
import { typeResultsOf } from "./type-results-reader.js";

// The type run inside pnpm eval: one promptfoo run holds the 46 field cases and
// the 70 type cases, and each gate reads only its own. The results here are
// built from real reads of the same documents pnpm eval reads, in the shape
// promptfoo writes, so the tests change one thing at a time.

interface Row {
  vars: { caseId: string };
  response: { output: string };
}

const ok = (caseId: string, body: object): Row => ({
  vars: { caseId },
  response: { output: JSON.stringify({ caseId, ...body }) },
});

const fileOf = (rows: readonly Row[]): string =>
  JSON.stringify({ results: { results: rows } });

describe("the type run inside pnpm eval", () => {
  const folder = mkdtempSync(join(tmpdir(), "eval-type-run-"));
  const folders = { ...EVAL_FOLDERS, holdout: folder };
  let fieldRows: Row[] = [];
  let typeRows: Row[] = [];

  beforeAll(async () => {
    const files = [
      ...(await generateHoldoutFiles()),
      ...(await generateHoldoutTypeFiles()),
    ];
    for (const file of files)
      writeFileSync(join(folder, file.name), file.bytes);
    const extractor = new MockExtractor();
    const scorer = new AccuracyScorer();
    for (const c of loadCases(folders)) {
      const given = await extractor.extract(c.pdfPath);
      fieldRows.push(
        ok(c.id, {
          set: c.set,
          layout: c.layout,
          score: scorer.scoreDocument(c.truth, given),
        }),
      );
    }
    const classifier = new MockClassifier();
    for (const c of loadTypeCases(folders)) {
      const read = await classifier.classify(c.pdfPath);
      typeRows.push(
        ok(c.id, {
          kind: "type",
          set: c.set,
          expected: c.expected,
          given: { type: read.type, confidence: read.confidence },
        }),
      );
    }
  }, 300_000);

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
    fieldRows = [];
    typeRows = [];
  });

  const wrong = (rows: readonly Row[], id: string, confidence: number): Row[] =>
    rows.map((r) =>
      r.vars.caseId === id
        ? ok(id, {
            kind: "type",
            set: "holdout",
            expected: "CUSTOMER_PO",
            given: { type: "OTHER", confidence },
          })
        : r,
    );

  // The typed-field rows are not in this file, so its verdict is not asked here:
  // typed-run.test.ts holds the five-gate verdict.
  it("writes both gates as passed, and the field part first", () => {
    const verdict = runGate(fileOf([...fieldRows, ...typeRows]), folders);
    expect(verdict.text).toContain("Gate: PASS");
    expect(verdict.text).toContain("Type gate: PASS");
    expect(verdict.text.indexOf("Gate: PASS")).toBeLessThan(
      verdict.text.indexOf("## Document types"),
    );
  });

  it("fails when the fields pass and a wrong type is given at 0.9", () => {
    const id = typeRows[3]?.vars.caseId ?? "";
    const verdict = runGate(
      fileOf([...fieldRows, ...wrong(typeRows, id, 0.9)]),
      folders,
    );
    expect(verdict.pass).toBe(false);
    expect(verdict.text).toContain("Gate: PASS");
    expect(verdict.text).toContain("Type gate: FAIL");
  });

  it("fails when the types pass and a field case has no result", () => {
    const verdict = runGate(
      fileOf([...fieldRows.slice(1), ...typeRows]),
      folders,
    );
    expect(verdict.pass).toBe(false);
    expect(verdict.text).toContain("Gate: FAIL");
    expect(verdict.text).toContain("Type gate: PASS");
  });

  it("writes the field text and fails when the type part cannot be read", () => {
    // The same fixtures without one type truth file: the fields read as before.
    const fixtures = join(folder, "fixtures");
    cpSync(EVAL_FOLDERS.chromium, fixtures, { recursive: true });
    rmSync(join(fixtures, "type-awb.truth.json"));
    const broken = { ...folders, chromium: fixtures };
    const verdict = runGate(fileOf([...fieldRows, ...typeRows]), broken);
    expect(verdict.pass).toBe(false);
    expect(verdict.text).toContain("could not be read");
  });

  it("keeps the type rows out of the field gate, and the field rows out of the type gate", () => {
    const both = fileOf([...fieldRows, ...typeRows]);
    expect(resultsOf(both, loadCases(folders))).toHaveLength(46);
    expect(
      resultsOf(both, loadCases(folders)).every((r) => r.error === null),
    ).toBe(true);
    const types = typeResultsOf(both, loadTypeCases(folders));
    expect(types).toHaveLength(70);
    expect(types.every((r) => r.caseId.startsWith("types/"))).toBe(true);
  });

  it("lists the 46 field cases and the 70 type cases for promptfoo", () => {
    expect(loadCases(folders)).toHaveLength(46);
    expect(loadTypeCases(folders)).toHaveLength(70);
  });
});

describe("the promptfoo assertion of a type case", () => {
  const load = async (): Promise<
    (output: string) => {
      pass: boolean;
      score: number;
      reason: string;
    }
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

  it("passes a right type and fails a wrong one, with the words", async () => {
    const assertDocument = await load();
    const body = (type: string) =>
      JSON.stringify({
        kind: "type",
        expected: "PACKING_LIST",
        given: { type, confidence: 0.95 },
      });
    expect(assertDocument(body("PACKING_LIST")).pass).toBe(true);
    const bad = assertDocument(body("OTHER"));
    expect(bad.pass).toBe(false);
    expect(bad.score).toBe(0);
    expect(bad.reason).toBe("type PACKING_LIST read as OTHER at 0.95");
  });
});
