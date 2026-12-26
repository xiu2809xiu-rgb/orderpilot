import { describe, expect, it } from "vitest";
import type { ClassifiedDocumentType } from "@orderpilot/shared";
import { TypeScorer, type ScoredTypeCase } from "./type-scorer.js";

const one = (
  id: string,
  expected: ClassifiedDocumentType,
  given: ClassifiedDocumentType,
  confidence = 0.95,
  set: ScoredTypeCase["set"] = "demo",
): ScoredTypeCase => ({ id, set, expected, given, confidence });

const rowOf = (figures: ReturnType<TypeScorer["score"]>, type: string) => {
  const row = figures.byType.find((r) => r.type === type);
  if (row === undefined) throw new Error(`no row for ${type}`);
  return row;
};

describe("the type scorer", () => {
  it("counts a right type, and counts nothing for an empty run", () => {
    const f = new TypeScorer().score([one("a", "CUSTOMER_PO", "CUSTOMER_PO")]);
    expect([f.total, f.right, f.accuracy]).toEqual([1, 1, 1]);
    expect(f.wrongAtNinety).toEqual([]);
    const none = new TypeScorer().score([]);
    expect([none.total, none.right, none.accuracy]).toEqual([0, 0, 0]);
  });

  it("counts a wrong type at 0.9 as confident, and one at 0.89 as not", () => {
    const f = new TypeScorer().score([
      one("at-90", "PACKING_LIST", "SALES_INVOICE", 0.9),
      one("at-89", "PACKING_LIST", "SALES_INVOICE", 0.89),
    ]);
    expect(f.wrongAtNinety).toEqual(["at-90"]);
    expect(f.right).toBe(0);
  });

  it("lists a right type under 0.9 apart from the figure, and never as a wrong one", () => {
    const f = new TypeScorer().score([
      one("sure", "OTHER", "OTHER", 0.9),
      one("unsure", "OTHER", "OTHER", 0.89),
    ]);
    expect(f.rightBelowNinety).toEqual(["unsure"]);
    expect(f.accuracy).toBe(1);
    expect(f.wrongAtNinety).toEqual([]);
  });

  it("gives null for a precision when nothing was given a type, and for a recall when no document has it", () => {
    const f = new TypeScorer().score([one("a", "AWB", "OTHER", 0.4)]);
    expect(rowOf(f, "AWB").recall).toBe(0);
    expect(rowOf(f, "AWB").precision).toBeNull();
    expect(rowOf(f, "OTHER").recall).toBeNull();
    expect(rowOf(f, "OTHER").precision).toBe(0);
  });

  it("is exact on a table by hand: three wrong pairs among ten documents", () => {
    // PO: 4 true, 3 given right, 1 read as PI. PI: 3 true, 2 right, 1 read as PO.
    // PL: 2 true, 1 right, 1 read as OTHER. Invoice: 1 true, 1 right.
    const f = new TypeScorer().score([
      one("po1", "CUSTOMER_PO", "CUSTOMER_PO"),
      one("po2", "CUSTOMER_PO", "CUSTOMER_PO"),
      one("po3", "CUSTOMER_PO", "CUSTOMER_PO"),
      one("po4", "CUSTOMER_PO", "PROFORMA_INVOICE", 0.5),
      one("pi1", "PROFORMA_INVOICE", "PROFORMA_INVOICE"),
      one("pi2", "PROFORMA_INVOICE", "PROFORMA_INVOICE"),
      one("pi3", "PROFORMA_INVOICE", "CUSTOMER_PO", 0.5),
      one("pl1", "PACKING_LIST", "PACKING_LIST"),
      one("pl2", "PACKING_LIST", "OTHER", 0.4),
      one("inv", "SALES_INVOICE", "SALES_INVOICE"),
    ]);
    expect([f.total, f.right, f.accuracy]).toEqual([10, 7, 0.7]);
    expect(rowOf(f, "CUSTOMER_PO")).toMatchObject({
      expected: 4,
      predicted: 4,
      right: 3,
      recall: 0.75,
      precision: 0.75,
    });
    expect(rowOf(f, "PROFORMA_INVOICE")).toMatchObject({
      expected: 3,
      predicted: 3,
      right: 2,
    });
    expect(rowOf(f, "PACKING_LIST")).toMatchObject({
      expected: 2,
      predicted: 1,
      right: 1,
      recall: 0.5,
      precision: 1,
    });
    expect(f.confusion).toEqual([
      { expected: "CUSTOMER_PO", given: "PROFORMA_INVOICE", count: 1 },
      { expected: "PROFORMA_INVOICE", given: "CUSTOMER_PO", count: 1 },
      { expected: "PACKING_LIST", given: "OTHER", count: 1 },
    ]);
  });

  it("gives the same confusion lines in the same order whatever the order of the cases", () => {
    const cases = [
      one("a", "PACKING_LIST", "OTHER", 0.4),
      one("b", "CUSTOMER_PO", "PROFORMA_INVOICE", 0.5),
      one("c", "CUSTOMER_PO", "PROFORMA_INVOICE", 0.5),
    ];
    const forward = new TypeScorer().score(cases).confusion;
    const backward = new TypeScorer().score([...cases].reverse()).confusion;
    expect(backward).toEqual(forward);
    expect(forward[0]).toEqual({
      expected: "CUSTOMER_PO",
      given: "PROFORMA_INVOICE",
      count: 2,
    });
  });

  it("counts each set apart", () => {
    const f = new TypeScorer().score([
      one("d", "CUSTOMER_PO", "CUSTOMER_PO", 0.95, "demo"),
      one("h1", "CUSTOMER_PO", "CUSTOMER_PO", 0.95, "holdout"),
      one("h2", "CUSTOMER_PO", "OTHER", 0.4, "holdout"),
    ]);
    expect(f.bySet).toEqual([
      { set: "demo", total: 1, right: 1 },
      { set: "holdout", total: 2, right: 1 },
      { set: "fixture", total: 0, right: 0 },
    ]);
  });
});
