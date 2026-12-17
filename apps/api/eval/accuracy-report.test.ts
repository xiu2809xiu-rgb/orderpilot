import { describe, expect, it } from "vitest";
import {
  AccuracyScorer,
  type GivenField,
  type TruthEntry,
} from "./accuracy-scorer.js";
import {
  AccuracyGate,
  figuresOf,
  type CaseResult,
  type EvalSet,
  type Expectation,
} from "./accuracy-report.js";

// A run of ten documents: 4 hold-out layouts with 2 each, one demo, one Chromium.
const TRUTH: TruthEntry[] = [
  { id: "poNumber", value: "PO-1" },
  { id: "currency", value: "USD" },
  { id: "customerName", value: "Acme Test Ltd" },
  { id: "lines.partNumber[0]", value: "AB-1" },
  { id: "lines.quantity[0]", value: "2" },
  { id: "lines.unitPrice[0]", value: "5.00" },
];
const exact = (): GivenField[] =>
  TRUTH.map((t) => ({ id: t.id, value: t.value, confidence: 0.95 }));

const LAYOUTS = ["boxed", "letter", "table", "branded"];
const EXPECTED: Expectation = {
  caseIds: [
    "demo/a",
    "chromium/c",
    ...LAYOUTS.flatMap((l) => ["1", "2"].map((n) => `holdout/${l}-${n}`)),
  ],
  holdoutPerLayout: 2,
  layouts: LAYOUTS,
};

function resultFor(caseId: string, given: GivenField[] = exact()): CaseResult {
  const set: EvalSet = caseId.startsWith("demo")
    ? "demo"
    : caseId.startsWith("chromium")
      ? "chromium"
      : "holdout";
  const layout =
    set === "holdout"
      ? (LAYOUTS.find((l) => caseId.includes(l)) ?? "?")
      : set === "demo"
        ? "table"
        : "chromium";
  return {
    caseId,
    set,
    layout,
    score: new AccuracyScorer().scoreDocument(TRUTH, given),
    error: null,
  };
}

const allRight = (): CaseResult[] =>
  EXPECTED.caseIds.map((id) => resultFor(id));
const gate = (results: CaseResult[]) =>
  new AccuracyGate().check(results, EXPECTED);

describe("the gate on a good run", () => {
  it("passes when every field is right", () => {
    expect(gate(allRight())).toEqual({ pass: true, failures: [] });
  });

  it("passes with one field missed in sixty and fails with four, so 95% is the line", () => {
    const miss = (given: GivenField[]) =>
      given.map((f) => (f.id === "customerName" ? { ...f, value: null } : f));
    const one = allRight().map((r, i) =>
      i === 0 ? resultFor(r.caseId, miss(exact())) : r,
    );
    expect(gate(one).pass).toBe(true); // 59 of 60 fields: 98.3%
    const four = allRight().map((r, i) =>
      i < 4 ? resultFor(r.caseId, miss(exact())) : r,
    );
    const verdict = gate(four); // 56 of 60: 93.3%
    expect(verdict.pass).toBe(false);
    expect(verdict.failures.join(" ")).toMatch(/under the 95.0% target/);
  });
});

describe("the gate on a run that went wrong", () => {
  it("fails when the headline is under 95%", () => {
    const wrong = (given: GivenField[]) =>
      given.map((f) =>
        f.id === "customerName" ? { ...f, value: "Other" } : f,
      );
    const results = allRight().map((r, i) =>
      i < 5 ? resultFor(r.caseId, wrong(exact())) : r,
    );
    expect(gate(results).pass).toBe(false);
  });

  it("fails on one wrong value given at 0.9 or more, even with the headline high", () => {
    const sure = exact().map((f) =>
      f.id === "customerName" ? { ...f, value: "Other", confidence: 0.93 } : f,
    );
    const results = allRight().map((r, i) =>
      i === 3 ? resultFor(r.caseId, sure) : r,
    );
    const verdict = gate(results);
    expect(
      figuresOf(
        results.flatMap((r) =>
          r.score
            ? [
                {
                  caseId: r.caseId,
                  set: r.set,
                  layout: r.layout,
                  score: r.score,
                },
              ]
            : [],
        ),
      ).fields.rate,
    ).toBeGreaterThan(0.95);
    expect(verdict.pass).toBe(false);
    expect(verdict.failures.join(" ")).toMatch(
      /wrong values were given at 0.9/,
    );
  });

  it("fails on one value invented at 0.9 or more, and passes the same value at 0.5", () => {
    const invent = (confidence: number): GivenField[] => [
      ...exact(),
      { id: "freight", value: "99.00", confidence },
    ];
    const sure = allRight().map((r, i) =>
      i === 3 ? resultFor(r.caseId, invent(0.9)) : r,
    );
    expect(gate(sure).failures.join(" ")).toMatch(/invented/);
    const unsure = allRight().map((r, i) =>
      i === 3 ? resultFor(r.caseId, invent(0.5)) : r,
    );
    expect(gate(unsure).pass).toBe(true);
  });

  it("fails when one match-critical field is wrong, even with the headline at 98%", () => {
    const bad = exact().map((f) =>
      f.id === "lines.quantity[0]" ? { ...f, value: "3", confidence: 0.5 } : f,
    );
    const results = allRight().map((r, i) =>
      i === 3 ? resultFor(r.caseId, bad) : r,
    );
    const verdict = gate(results);
    expect(verdict.pass).toBe(false);
    expect(verdict.failures.join(" ")).toMatch(
      /Part number, quantity, unit price and currency/,
    );
  });

  it("fails when the Chromium PO, the one our generator did not make, is under the target", () => {
    const poor = exact().filter((f) => f.id === "poNumber");
    const results = allRight().map((r) =>
      r.set === "chromium" ? resultFor(r.caseId, poor) : r,
    );
    expect(gate(results).failures.join(" ")).toMatch(/Chromium-printed PO/);
  });
});

describe("the gate on the silent ways to pass", () => {
  it("fails on no results at all", () => {
    expect(gate([]).pass).toBe(false);
  });

  it("fails when a case never came back, however good the others are", () => {
    const verdict = gate(allRight().slice(1));
    expect(verdict.pass).toBe(false);
    expect(verdict.failures.join(" ")).toMatch(/No result for: demo\/a/);
  });

  it("fails on a case that ended in an error, and names it", () => {
    const results = allRight().map((r, i) =>
      i === 2
        ? { ...r, score: null, error: "the scoring process ended with 1" }
        : r,
    );
    const verdict = gate(results);
    expect(verdict.pass).toBe(false);
    expect(verdict.failures.join(" ")).toMatch(/ended in an error/);
  });

  it("fails on a case counted twice and on a case nobody asked for", () => {
    expect(gate([...allRight(), resultFor("demo/a")]).pass).toBe(false);
    expect(gate([...allRight().slice(1), resultFor("demo/zzz")]).pass).toBe(
      false,
    );
  });

  it("fails when a hold-out layout has fewer documents than it should, even if every result is right", () => {
    const shortExpected: Expectation = {
      ...EXPECTED,
      caseIds: EXPECTED.caseIds.filter((id) => !id.includes("letter-2")),
    };
    const results = shortExpected.caseIds.map((id) => resultFor(id));
    const verdict = new AccuracyGate().check(results, shortExpected);
    expect(verdict.pass).toBe(false);
    expect(verdict.failures.join(" ")).toMatch(
      /hold-out has 1 letter documents, not 2/,
    );
  });

  it("fails when the whole hold-out is missing and only the demo and Chromium documents came back", () => {
    const only: Expectation = {
      ...EXPECTED,
      caseIds: ["demo/a", "chromium/c"],
    };
    const verdict = new AccuracyGate().check(
      only.caseIds.map((id) => resultFor(id)),
      only,
    );
    expect(verdict.pass).toBe(false);
    expect(verdict.failures.join(" ")).toMatch(
      /hold-out has 0 boxed documents/,
    );
  });
});

describe("the figures", () => {
  it("average each document too, so one long PO cannot carry the headline", () => {
    const long: TruthEntry[] = Array.from({ length: 20 }, (_, i) => ({
      id: `lines.description[${String(i)}]`,
      value: "x",
    }));
    const scorer = new AccuracyScorer();
    const big = scorer.scoreDocument(
      long,
      long.map((t) => ({ id: t.id, value: t.value, confidence: 0.9 })),
    );
    const small = scorer.scoreDocument(TRUTH, []);
    const figures = figuresOf([
      { caseId: "a", set: "demo", layout: "table", score: big },
      { caseId: "b", set: "demo", layout: "table", score: small },
    ]);
    expect(figures.fields.rate).toBeCloseTo(20 / 26);
    expect(figures.perDocumentMean).toBeCloseTo(0.5);
  });
});
