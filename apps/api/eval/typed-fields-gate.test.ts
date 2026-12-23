import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateHoldoutTypeFiles } from "../../../packages/synthetic-documents/src/holdout.js";
import {
  AccuracyGate,
  type CaseResult,
  type Expectation,
} from "./accuracy-report.js";
import type { GivenField } from "./accuracy-scorer.js";
import { EVAL_FOLDERS } from "./eval-catalogue.js";
import { profileOf } from "./field-profile.js";
import { MockTypedExtractor } from "./mock-typed-extractor.js";
import { NO_RESULTS } from "./silent-pass.js";
import { HAND_EXPECTATION } from "./type-gate-fixtures.js";
import { TypeGate } from "./type-gate.js";
import {
  TYPED_FIELD_TYPES,
  loadTypedFieldCases,
  typedExpectationOf,
  type TypedExpectation,
  type TypedFieldCase,
  type TypedFieldType,
} from "./typed-fields-catalogue.js";
import { TypedFieldsGate, type TypedResult } from "./typed-fields-gate.js";
import { TypedFieldsScorer } from "./typed-fields-scorer.js";

// The gate of each typed-field figure, one test for each of its conditions over
// all three types. Every fault is built from what MockTypedExtractor really
// reads, with one value changed, and every test asserts the whole failure list.
// The three Chromium pages are not printed yet, so each type's Chromium case is
// a copy of one of its hold-out documents under a Chromium id: the gate takes
// the set from the catalogue's id, never from the file.

interface Fixture {
  readonly cases: TypedFieldCase[];
  readonly given: Map<string, GivenField[]>;
}

const folder = mkdtempSync(join(tmpdir(), "eval-typed-gate-"));
const fixture: Fixture = { cases: [], given: new Map() };

beforeAll(async () => {
  for (const file of await generateHoldoutTypeFiles()) {
    writeFileSync(join(folder, file.name), file.bytes);
  }
  const loaded = loadTypedFieldCases({ ...EVAL_FOLDERS, holdout: folder });
  const extractor = new MockTypedExtractor();
  for (const c of loaded) {
    fixture.given.set(c.id, await extractor.extract(c.pdfPath, c.type));
  }
  const standIns = TYPED_FIELD_TYPES.map(({ type, short }): TypedFieldCase => {
    const source = loaded.filter((c) => c.type === type).at(-1);
    if (source === undefined) throw new Error("no hold-out document");
    return {
      ...source,
      id: `typed-fields/${short}/chromium/synthetic-${short}-chromium`,
      set: "chromium",
      layout: "chromium",
    };
  });
  for (const c of standIns) {
    const source = loaded.filter((l) => l.type === c.type).at(-1);
    fixture.given.set(c.id, fixture.given.get(source?.id ?? "") ?? []);
  }
  fixture.cases.push(...loaded, ...standIns);
}, 300_000);

afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

const resultOf = (
  c: TypedFieldCase,
  given: readonly GivenField[],
): TypedResult => {
  const scored = new TypedFieldsScorer(profileOf(c.type)).score(c.truth, given);
  return {
    caseId: c.id,
    type: c.type,
    set: c.set,
    score: scored.score,
    notRead: scored.notRead,
    readNotScored: scored.readNotScored,
    error: null,
  };
};

const casesOf = (type: TypedFieldType): TypedFieldCase[] =>
  fixture.cases.filter((c) => c.type === type);

const realResults = (type: TypedFieldType): TypedResult[] =>
  casesOf(type).map((c) => resultOf(c, fixture.given.get(c.id) ?? []));

/** The results of a type with one document's fields changed by `edit`. */
const changed = (
  type: TypedFieldType,
  caseId: string,
  edit: (given: GivenField[]) => GivenField[],
): TypedResult[] =>
  casesOf(type).map((c) => {
    const given = fixture.given.get(c.id) ?? [];
    return resultOf(c, c.id === caseId ? edit([...given]) : given);
  });

const expectationOf = (type: TypedFieldType): TypedExpectation =>
  typedExpectationOf(casesOf(type), type);

const idOf = (type: TypedFieldType, set: string, nth = 0): string => {
  const found = casesOf(type).filter((c) => c.set === set)[nth];
  if (found === undefined) throw new Error("no such case");
  return found.id;
};

/** A field of the document with a new value, at a confidence. */
const set = (
  given: GivenField[],
  id: string,
  value: string,
  confidence: number,
): GivenField[] =>
  given.map((f) => (f.id === id ? { ...f, value, confidence } : f));

// The rates of the two rate tests, measured with this fixture: every description
// of the generated documents read wrong, at 0.5, so nothing else fails.
const RATES: Readonly<Record<TypedFieldType, readonly [string, string]>> = {
  PROFORMA_INVOICE: ["91.0%", "89.3%"],
  SALES_INVOICE: ["89.7%", "88.5%"],
  PACKING_LIST: ["82.2%", "80.0%"],
};

const gateOf = (type: TypedFieldType): TypedFieldsGate =>
  new TypedFieldsGate(profileOf(type));

describe.each(TYPED_FIELD_TYPES)("the gate of $type", ({ type }) => {
  const check = (results: TypedResult[], expected = expectationOf(type)) =>
    gateOf(type).check(results, expected);

  it("passes on what the Mock AI really reads", () => {
    expect(check(realResults(type))).toEqual({ pass: true, failures: [] });
  });

  it("fails an empty run with that one sentence", () => {
    expect(check([])).toEqual({ pass: false, failures: [NO_RESULTS] });
  });

  it("fails a count that differs from the cases asked, in that one sentence", () => {
    const expected = expectationOf(type);
    const asked = {
      ...expected,
      caseIds: [...expected.caseIds, expected.caseIds[0] ?? ""],
    };
    expect(check(realResults(type), asked).failures).toEqual([
      `The run returned ${String(asked.caseIds.length - 1)} results but ${String(asked.caseIds.length)} were expected.`,
    ]);
  });

  it("fails a missing case, and says which", () => {
    const missing = idOf(type, "holdout");
    const results = realResults(type).filter((r) => r.caseId !== missing);
    expect(check(results).failures).toEqual([
      `The run returned ${String(results.length)} results but ${String(results.length + 1)} were expected.`,
      `No result for: ${missing}.`,
    ]);
  });

  it("fails a repeated case, and says which", () => {
    const results = realResults(type);
    const again = results.find((r) => r.caseId === idOf(type, "demo"));
    if (again === undefined) throw new Error("no demo result");
    expect(check([...results, again]).failures).toEqual([
      `The run returned ${String(results.length + 1)} results but ${String(results.length)} were expected.`,
      `More than one result for: ${again.caseId}.`,
    ]);
  });

  it("fails a case nobody asked for, and says which", () => {
    const results = realResults(type);
    const first = results[0];
    if (first === undefined) throw new Error("no result");
    const extra = { ...first, caseId: "typed-fields/x" };
    expect(check([...results, extra]).failures).toEqual([
      `The run returned ${String(results.length + 1)} results but ${String(results.length)} were expected.`,
      "Results for cases that were not asked for: typed-fields/x.",
    ]);
  });

  it("fails a case that ended in an error, and counts it as failed", () => {
    const id = idOf(type, "holdout");
    const results = realResults(type).map((r) =>
      r.caseId === id ? { ...r, score: null, error: "the provider failed" } : r,
    );
    expect(check(results).failures).toEqual([
      `1 cases ended in an error and count as failed: ${id} (the provider failed).`,
    ]);
  });

  it("fails a hold-out that is short, at 4, and no other rule with it", () => {
    const dropped = idOf(type, "holdout");
    const cases = casesOf(type).filter((c) => c.id !== dropped);
    const results = realResults(type).filter((r) => r.caseId !== dropped);
    expect(check(results, typedExpectationOf(cases, type)).failures).toEqual([
      `The hold-out has 4 ${type} documents, not 5.`,
    ]);
  });

  it("fails a hold-out that is long, at 6, and no other rule with it", () => {
    const source = casesOf(type).find((c) => c.set === "holdout");
    if (source === undefined) throw new Error("no hold-out case");
    const extra: TypedFieldCase = { ...source, id: `${source.id}-again` };
    const cases = [...casesOf(type), extra];
    const results = [
      ...realResults(type),
      resultOf(extra, fixture.given.get(source.id) ?? []),
    ];
    expect(check(results, typedExpectationOf(cases, type)).failures).toEqual([
      `The hold-out has 6 ${type} documents, not 5.`,
    ]);
  });

  it("fails a demo set that is short and a Chromium set that is long", () => {
    const demo = idOf(type, "demo");
    const noDemo = casesOf(type).filter((c) => c.id !== demo);
    expect(
      check(
        realResults(type).filter((r) => r.caseId !== demo),
        typedExpectationOf(noDemo, type),
      ).failures,
    ).toEqual([
      `The demo set has ${String(noDemo.filter((c) => c.set === "demo").length)} ${type} documents, not ${String(expectationOf(type).perSet.demo)}.`,
    ]);
    const chromium = casesOf(type).find((c) => c.set === "chromium");
    if (chromium === undefined) throw new Error("no Chromium case");
    const extra: TypedFieldCase = { ...chromium, id: `${chromium.id}-again` };
    expect(
      check(
        [
          ...realResults(type),
          resultOf(extra, fixture.given.get(chromium.id) ?? []),
        ],
        typedExpectationOf([...casesOf(type), extra], type),
      ).failures,
    ).toEqual([`The Chromium set has 2 ${type} documents, not 1.`]);
  });

  it("fails a Chromium set with no document, on its count and on its rate", () => {
    const chromium = idOf(type, "chromium");
    const cases = casesOf(type).filter((c) => c.id !== chromium);
    expect(
      check(
        realResults(type).filter((r) => r.caseId !== chromium),
        typedExpectationOf(cases, type),
      ).failures,
    ).toEqual([
      `The Chromium set has 0 ${type} documents, not 1.`,
      `Field match rate on the Chromium-printed ${type} is 0.0%, under the 95.0% target.`,
    ]);
  });

  it("fails a rate under 95% on the demo and hold-out documents, and says the rate", () => {
    const results = casesOf(type).map((c) => {
      const given = fixture.given.get(c.id) ?? [];
      return resultOf(
        c,
        c.set === "chromium"
          ? given
          : given.map((f) =>
              f.id.startsWith("lines.description[")
                ? { ...f, value: "x", confidence: 0.5 }
                : f,
            ),
      );
    });
    expect(check(results).failures).toEqual([
      `Field match rate on the demo and hold-out ${type} documents is ${RATES[type][0]}, under the 95.0% target.`,
    ]);
  });

  it("fails a rate under 95% on the Chromium document, and says the rate", () => {
    const id = idOf(type, "chromium");
    const results = changed(type, id, (given) =>
      given.map((f) =>
        f.id.startsWith("lines.description[")
          ? { ...f, value: "x", confidence: 0.5 }
          : f,
      ),
    );
    expect(check(results).failures).toEqual([
      `Field match rate on the Chromium-printed ${type} is ${RATES[type][1]}, under the 95.0% target.`,
    ]);
  });

  it("fails a wrong description given at 0.9, with the rate still at 95% or more", () => {
    const id = idOf(type, "holdout", 1);
    const results = changed(type, id, (given) =>
      set(given, "lines.description[0]", "a made-up name", 0.9),
    );
    expect(check(results).failures).toEqual([
      "1 wrong values were given at 0.9 confidence or more. None may be.",
    ]);
  });

  it("fails a value invented at 0.9 for a field the truth lacks", () => {
    const id = idOf(type, "demo");
    const results = changed(type, id, (given) => [
      ...given,
      { id: "freight", value: "5.00", confidence: 0.9 },
    ]);
    expect(check(results).failures).toEqual([
      "1 values were invented for fields the truth lacks, at 0.9 confidence or more. None may be.",
    ]);
  });

  it("passes a value invented at under 0.9: reported by the report, not by the gate", () => {
    const id = idOf(type, "demo");
    const results = changed(type, id, (given) => [
      ...given,
      { id: "freight", value: "5.00", confidence: 0.5 },
    ]);
    expect(check(results)).toEqual({ pass: true, failures: [] });
  });

  it("fails a wrong quantity given at 0.5, with the rate still at 95% or more", () => {
    const id = idOf(type, "holdout", 2);
    const results = changed(type, id, (given) =>
      set(given, "lines.quantity[0]", "9999", 0.5),
    );
    const words =
      type === "PACKING_LIST"
        ? "Part number and quantity"
        : "Part number, quantity, unit price and currency";
    const [sentence, ...rest] = check(results).failures;
    expect(rest).toEqual([]);
    expect(sentence).toMatch(
      new RegExp(`^${words} are \\d+ right of \\d+\\. All must be right\\.$`),
    );
    const critical = results
      .flatMap((r) => r.score?.fields ?? [])
      .filter((f) => f.critical);
    const right = critical.filter((f) => f.verdict === "correct").length;
    expect(sentence).toBe(
      `${words} are ${String(right)} right of ${String(critical.length)}. All must be right.`,
    );
  });

  it("fails a result that claims another set than the catalogue's", () => {
    const id = idOf(type, "holdout");
    const results = realResults(type).map((r) =>
      r.caseId === id ? { ...r, set: "demo" as const } : r,
    );
    expect(check(results).failures).toEqual([
      `Results that name another type or set than the catalogue: ${id} says ${type} in the demo set, the catalogue says ${type} in the holdout set.`,
    ]);
  });

  it("fails a result that claims another type than the catalogue's", () => {
    const id = idOf(type, "holdout");
    const other: TypedFieldType =
      type === "PACKING_LIST" ? "SALES_INVOICE" : "PACKING_LIST";
    const results = realResults(type).map((r) =>
      r.caseId === id ? { ...r, type: other } : r,
    );
    expect(check(results).failures).toEqual([
      `Results that name another type or set than the catalogue: ${id} says ${other} in the holdout set, the catalogue says ${type} in the holdout set.`,
    ]);
  });
});

describe("the gate of a PI and a bank detail", () => {
  it("fails a bank detail given at 0.9, which is never a field, though the truth holds one", () => {
    const type = "PROFORMA_INVOICE";
    const id = idOf(type, "demo");
    const results = changed(type, id, (given) => [
      ...given,
      { id: "bankName", value: "Fake Bank", confidence: 0.9 },
    ]);
    expect(gateOf(type).check(results, expectationOf(type)).failures).toEqual([
      "1 values were invented for fields the truth lacks, at 0.9 confidence or more. None may be.",
    ]);
  });
});

describe("the gate of a packing list and its cartons", () => {
  it("does not fail a carton count that a reader gave, and lists it", () => {
    const type = "PACKING_LIST";
    const id = idOf(type, "demo");
    const results = changed(type, id, (given) => [
      ...given,
      { id: "totalCartons", value: "4", confidence: 0.95 },
    ]);
    expect(gateOf(type).check(results, expectationOf(type))).toEqual({
      pass: true,
      failures: [],
    });
    expect(results.find((r) => r.caseId === id)?.readNotScored).toEqual([
      "totalCartons",
    ]);
  });
});

describe("the three gates and the silent ways to pass", () => {
  // The same fault gives the same sentence in all three, where they share one.
  const ids = ["a", "b", "c"];
  const accuracy = (results: CaseResult[]): readonly string[] => {
    const expected: Expectation = {
      caseIds: ids,
      holdoutPerLayout: 0,
      layouts: [],
    };
    return new AccuracyGate().check(results, expected).failures;
  };
  const type = (caseIds: string[]): readonly string[] => {
    const rows = caseIds.map((caseId) => ({
      caseId,
      set: "demo" as const,
      expected: "AWB" as const,
      given: null,
      error: "boom",
    }));
    return new TypeGate().check(rows, { ...HAND_EXPECTATION, caseIds: ids })
      .failures;
  };
  const typed = (caseIds: string[]): readonly string[] => {
    const rows: TypedResult[] = caseIds.map((caseId) => ({
      caseId,
      type: "PACKING_LIST",
      set: "demo",
      score: null,
      notRead: [],
      readNotScored: [],
      error: "boom",
    }));
    return new TypedFieldsGate(profileOf("PACKING_LIST")).check(rows, {
      type: "PACKING_LIST",
      caseIds: ids,
      setById: {},
      perSet: { demo: 0, holdout: 0, chromium: 0 },
    }).failures;
  };
  const accuracyRows = (caseIds: string[]): CaseResult[] =>
    caseIds.map((caseId) => ({
      caseId,
      set: "demo",
      layout: "house",
      score: null,
      error: "boom",
    }));

  const SILENT = [
    "The run returned",
    "No result for",
    "More than one result",
    "Results for cases",
    "cases ended in an error",
  ];
  const silent = (failures: readonly string[]): string[] =>
    failures.filter((f) => SILENT.some((start) => f.includes(start)));

  it("write one sentence for no results", () => {
    expect(
      new AccuracyGate().check([], {
        caseIds: ids,
        holdoutPerLayout: 0,
        layouts: [],
      }).failures,
    ).toEqual([NO_RESULTS]);
    expect(new TypeGate().check([], HAND_EXPECTATION).failures).toEqual([
      NO_RESULTS,
    ]);
    expect(typed([])).toEqual([NO_RESULTS]);
  });

  it("write the same sentences for a missing, a repeated, an unknown case and an error", () => {
    const fault = ["a", "a", "z"];
    expect(silent(typed(fault))).toEqual([
      "No result for: b, c.",
      "More than one result for: a.",
      "Results for cases that were not asked for: z.",
      "3 cases ended in an error and count as failed: a (boom); a (boom); z (boom).",
    ]);
    expect(silent(typed(fault))).toEqual(silent(accuracy(accuracyRows(fault))));
    expect(silent(typed(fault))).toEqual(silent(type(fault)));
  });

  it("write the same sentence for a count that differs", () => {
    const short = ["a", "b"];
    expect(typed(short)[0]).toBe(
      "The run returned 2 results but 3 were expected.",
    );
    expect(type(short)[0]).toBe(typed(short)[0]);
    expect(accuracy(accuracyRows(short))[0]).toBe(typed(short)[0]);
  });
});
