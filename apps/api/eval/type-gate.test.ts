import { describe, expect, it } from "vitest";
import {
  AWB_ID,
  FIRST_PI_ID,
  FIRST_PO_ID,
  HAND_EXPECTATION,
  allRight,
  withWrong,
} from "./type-gate-fixtures.js";
import { TypeGate, type TypeResult } from "./type-gate.js";
import type { TypeExpectation } from "./type-catalogue.js";

const gate = new TypeGate();
const failuresOf = (results: readonly TypeResult[]): string[] => [
  ...gate.check(results, HAND_EXPECTATION).failures,
];
const said = (results: readonly TypeResult[], words: string): boolean =>
  failuresOf(results).some((f) => f.includes(words));

describe("the type gate, one condition at a time", () => {
  it("passes when every one of the 70 is read at its true type", () => {
    expect(allRight()).toHaveLength(70);
    expect(gate.check(allRight(), HAND_EXPECTATION)).toEqual({
      pass: true,
      failures: [],
    });
  });

  it("fails a run with no results", () => {
    expect(gate.check([], HAND_EXPECTATION)).toEqual({
      pass: false,
      failures: ["The run returned no results."],
    });
  });

  it("fails 69 results, and says which case has none", () => {
    const results = allRight().filter((r) => r.caseId !== AWB_ID);
    expect(said(results, "returned 69 results but 70 were expected")).toBe(
      true,
    );
    expect(said(results, `No result for: ${AWB_ID}.`)).toBe(true);
  });

  it("fails a run of 70 that lacks the AWB and repeats a PO, and says each", () => {
    const first = allRight().find((r) => r.caseId === FIRST_PO_ID);
    if (first === undefined) throw new Error("no first PO");
    const results = [...allRight().filter((r) => r.caseId !== AWB_ID), first];
    expect(results).toHaveLength(70);
    expect(said(results, "returned 70")).toBe(false);
    expect(said(results, `No result for: ${AWB_ID}.`)).toBe(true);
    expect(said(results, `More than one result for: ${FIRST_PO_ID}.`)).toBe(
      true,
    );
    expect(said(results, "No document of type AWB among the results.")).toBe(
      true,
    );
  });

  it("fails an id that was not asked for", () => {
    const results = allRight().map((r) =>
      r.caseId === AWB_ID ? { ...r, caseId: "types/fixture/type-extra" } : r,
    );
    expect(
      said(
        results,
        "Results for cases that were not asked for: types/fixture/type-extra.",
      ),
    ).toBe(true);
  });

  it("fails one case that ended in an error, and never reads it as OTHER", () => {
    const results = allRight().map((r): TypeResult =>
      r.caseId === FIRST_PI_ID
        ? { ...r, given: null, error: "refused: no_text_layer" }
        : r,
    );
    expect(
      said(
        results,
        `1 cases ended in an error and count as failed: ${FIRST_PI_ID} (refused: no_text_layer).`,
      ),
    ).toBe(true);
    expect(gate.check(results, HAND_EXPECTATION).pass).toBe(false);
  });

  it("fails a type with no case, when the AWB file is gone and the gate was asked for 69", () => {
    const asked: TypeExpectation = {
      ...HAND_EXPECTATION,
      caseIds: HAND_EXPECTATION.caseIds.filter((id) => id !== AWB_ID),
    };
    const results = allRight().filter((r) => r.caseId !== AWB_ID);
    expect(results).toHaveLength(69);
    const verdict = gate.check(results, asked);
    expect(verdict.pass).toBe(false);
    expect(verdict.failures).toEqual([
      "No document of type AWB among the results.",
    ]);
  });

  it("fails a hold-out of 4 PIs where 5 are asked for", () => {
    const results = allRight().filter((r) => r.caseId !== FIRST_PI_ID);
    expect(
      said(results, "The hold-out has 4 PROFORMA_INVOICE documents, not 5."),
    ).toBe(true);
  });

  it("counts the hold-out by the catalogue's set, not by the set a result names", () => {
    const relabelled = allRight().map((r): TypeResult =>
      r.caseId === FIRST_PI_ID ? { ...r, set: "demo" } : r,
    );
    expect(gate.check(relabelled, HAND_EXPECTATION)).toEqual({
      pass: true,
      failures: [],
    });
    const hidden = allRight().filter((r) => r.caseId !== FIRST_PI_ID);
    const moved = [
      ...hidden,
      {
        ...allRight().find((r) => r.caseId === FIRST_PI_ID),
        caseId: "types/demo/pi-1",
        set: "holdout",
      } as TypeResult,
    ];
    expect(said(moved, "The hold-out has 4 PROFORMA_INVOICE documents")).toBe(
      true,
    );
  });

  it("fails a wrong type at 0.9 confidence, and passes one at 0.89 when the rest is right", () => {
    const at90 = withWrong(FIRST_PI_ID, "CUSTOMER_PO", 0.9);
    expect(said(at90, "wrong types were given at 0.9 confidence or more")).toBe(
      true,
    );
    expect(gate.check(at90, HAND_EXPECTATION).pass).toBe(false);
    const at89 = withWrong(FIRST_PI_ID, "CUSTOMER_PO", 0.89);
    expect(said(at89, "wrong types were given at 0.9 confidence or more")).toBe(
      false,
    );
    expect(gate.check(at89, HAND_EXPECTATION)).toEqual({
      pass: true,
      failures: [],
    });
  });

  it("fails accuracy under 95%: 67 of 70 right passes, 66 of 70 does not", () => {
    const wrongAt = (n: number): TypeResult[] => {
      let results = allRight();
      for (const r of allRight().slice(0, n)) {
        results = withWrong(r.caseId, "OTHER", 0.4, results);
      }
      return results;
    };
    expect(gate.check(wrongAt(3), HAND_EXPECTATION).pass).toBe(true);
    const four = wrongAt(4);
    expect(
      said(
        four,
        "Document type accuracy is 94.3% (66 of 70), under the 95.0% target.",
      ),
    ).toBe(true);
    expect(gate.check(four, HAND_EXPECTATION).pass).toBe(false);
  });

  it("passes exactly 95% and fails just under it, on a table made for the boundary", () => {
    const ids = Array.from(
      { length: 20 },
      (_, i) => `types/demo/po-${String(i)}`,
    );
    const small: TypeExpectation = {
      caseIds: ids,
      typeById: Object.fromEntries(ids.map((id) => [id, "CUSTOMER_PO"])),
      setById: Object.fromEntries(ids.map((id) => [id, "demo"])),
      requiredTypes: [],
      holdoutPerType: {},
    };
    const run = (right: number): TypeResult[] =>
      ids.map((caseId, i) => ({
        caseId,
        set: "demo",
        expected: "CUSTOMER_PO",
        given: { type: i < right ? "CUSTOMER_PO" : "OTHER", confidence: 0.5 },
        error: null,
      }));
    expect(gate.check(run(19), small)).toEqual({ pass: true, failures: [] });
    expect(gate.check(run(18), small).failures).toEqual([
      "Document type accuracy is 90.0% (18 of 20), under the 95.0% target.",
    ]);
  });

  it("takes the true type from the catalogue: a result that names its own, wrong, type still fails", () => {
    const results = allRight().map((r): TypeResult =>
      r.caseId === FIRST_PI_ID
        ? {
            ...r,
            expected: "CUSTOMER_PO",
            given: { type: "CUSTOMER_PO", confidence: 0.5 },
          }
        : r,
    );
    expect(
      said(
        results,
        `${FIRST_PI_ID} says CUSTOMER_PO, the catalogue says PROFORMA_INVOICE`,
      ),
    ).toBe(true);
    expect(gate.check(results, HAND_EXPECTATION).pass).toBe(false);
  });
});
