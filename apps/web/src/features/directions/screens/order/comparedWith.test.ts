import type { CheckResult, DocumentType } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { comparisonOf, papersThatDiffer } from "./comparedWith";

type Side = DocumentType | "BUSINESS_CENTRAL";

const side = (type: Side) => ({
  type,
  label: type,
  shortLabel: type,
  number: null,
});

/** A result as the tracker gives it: the later document held against the earlier one. */
const result = (
  [from, to]: [Side, Side],
  outcome: CheckResult["outcome"],
  chipKind?: CheckResult["chipKind"],
): CheckResult => ({
  id: `${from}-${to}-${outcome}`,
  ruleId: "mock.doc",
  ruleLabel: `${from} against ${to}`,
  orderNo: "SO-1",
  outcome,
  expected: "1",
  actual: "1",
  tolerance: { label: "Exact", value: "0" },
  evidence: [],
  checkedAt: "2026-12-10T09:00:00.000Z",
  pair: { from: side(from), to: side(to) },
  ...(chipKind ? { chipKind } : {}),
});

/** The same result from a rule that does not name its two sides. */
const unnamed = (outcome: CheckResult["outcome"]): CheckResult => ({
  ...result(["CUSTOMER_PO", "PACKING_LIST"], outcome),
  pair: undefined,
});

describe("what a document was compared with", () => {
  it.each<[DocumentType, Side]>([
    ["PROFORMA_INVOICE", "CUSTOMER_PO"],
    ["PACKING_LIST", "CUSTOMER_PO"],
    ["SALES_INVOICE", "PROFORMA_INVOICE"],
    ["SALES_INVOICE", "CUSTOMER_PO"],
    ["AWB", "PACKING_LIST"],
    ["BILL_OF_LADING", "PACKING_LIST"],
  ])("is, for a %s, the %s of its own check", (type, earlier) => {
    expect(comparisonOf(type, [result([earlier, type], "pass")])).toEqual({
      state: "matches",
      partner: earlier,
      tone: null,
    });
    expect(comparisonOf(type, [result([earlier, type], "fail")])).toEqual({
      state: "differs",
      partner: earlier,
      tone: "destructive",
    });
  });

  const ofPo = [
    result(["BUSINESS_CENTRAL", "BUSINESS_CENTRAL"], "pass"),
    result(["CUSTOMER_PO", "PROFORMA_INVOICE"], "pass"),
    result(["CUSTOMER_PO", "PACKING_LIST"], "fail"),
  ];
  const bcWarns = result(
    ["BUSINESS_CENTRAL", "BUSINESS_CENTRAL"],
    "fail",
    "warning",
  );

  it("is Business Central for the PO, whatever a later document says of it", () => {
    expect(comparisonOf("CUSTOMER_PO", ofPo)).toEqual({
      state: "matches",
      partner: "BUSINESS_CENTRAL",
      tone: null,
    });
  });

  it("is not named when a check against Business Central fails: it may be about the stock", () => {
    expect(comparisonOf("CUSTOMER_PO", [...ofPo, bcWarns])).toEqual({
      state: "differs",
      partner: null,
      tone: "warning",
    });
  });

  it("is the paper it differs from, wherever a failed check against Business Central stands", () => {
    const own = result(["CUSTOMER_PO", "PACKING_LIST"], "fail");
    for (const readBy of [
      [bcWarns, own],
      [own, bcWarns],
    ]) {
      expect(comparisonOf("PACKING_LIST", readBy)).toMatchObject({
        state: "differs",
        partner: "CUSTOMER_PO",
      });
    }
  });

  it.each(["pending", "overdue"] as const)(
    "stays as it was when its next check is %s",
    (outcome) => {
      expect(
        comparisonOf("PACKING_LIST", [
          result(["CUSTOMER_PO", "PACKING_LIST"], "pass"),
          result(["PACKING_LIST", "AWB"], outcome),
        ]),
      ).toEqual({ state: "matches", partner: "CUSTOMER_PO", tone: null });
    },
  );

  it.each(["pending", "overdue"] as const)(
    "is nothing yet while its own check is %s",
    (outcome) => {
      expect(
        comparisonOf("AWB", [result(["PACKING_LIST", "AWB"], outcome)]),
      ).toEqual({ state: "unchecked", partner: null, tone: null });
    },
  );

  it("is not named when no check is about the document itself", () => {
    expect(
      comparisonOf("PROFORMA_INVOICE", [
        result(["PROFORMA_INVOICE", "SALES_INVOICE"], "pass"),
      ]),
    ).toEqual({ state: "matches", partner: null, tone: null });
    expect(
      comparisonOf("PROFORMA_INVOICE", [
        result(["PROFORMA_INVOICE", "SALES_INVOICE"], "fail"),
      ]),
    ).toMatchObject({ state: "differs", partner: null });
    expect(comparisonOf("PAYMENT_ADVICE", [])).toEqual({
      state: "unchecked",
      partner: null,
      tone: null,
    });
  });

  it("never lets a named match hide a difference found by a result that names no sides", () => {
    const named = result(["CUSTOMER_PO", "PACKING_LIST"], "pass");
    expect(
      comparisonOf("PACKING_LIST", [named, unnamed("fail")]),
    ).toMatchObject({ state: "differs", partner: null });
    expect(
      comparisonOf("PACKING_LIST", [named, unnamed("pass")]),
    ).toMatchObject({ state: "matches", partner: "CUSTOMER_PO" });
  });

  it("is named by any of its checks that names its sides", () => {
    for (const outcome of ["pass", "fail"] as const) {
      expect(
        comparisonOf("PACKING_LIST", [
          unnamed(outcome),
          result(["CUSTOMER_PO", "PACKING_LIST"], outcome),
        ]).partner,
      ).toBe("CUSTOMER_PO");
    }
  });

  it("says that a document differs from one it has no words for, without a name", () => {
    expect(
      comparisonOf("PACKING_LIST", [
        result(["DELIVERY_ORDER", "PACKING_LIST"], "fail"),
      ]),
    ).toMatchObject({ state: "differs", partner: null });
  });

  it("is as loud as the worst of the document's own differences", () => {
    const amber = result(["CUSTOMER_PO", "PACKING_LIST"], "fail", "warning");
    const red = result(["CUSTOMER_PO", "PACKING_LIST"], "fail");
    const late = result(["PACKING_LIST", "AWB"], "overdue");
    const nextFails = result(["PACKING_LIST", "AWB"], "fail");
    const toneOf = (...readBy: CheckResult[]) =>
      comparisonOf("PACKING_LIST", readBy).tone;
    expect(toneOf(amber, late)).toBe("warning");
    expect(toneOf(amber, nextFails)).toBe("warning");
    expect(toneOf(amber, red)).toBe("destructive");
  });
});

describe("the two papers that differ", () => {
  it.each<[DocumentType, Side]>([
    ["PROFORMA_INVOICE", "CUSTOMER_PO"],
    ["PACKING_LIST", "CUSTOMER_PO"],
    ["SALES_INVOICE", "PROFORMA_INVOICE"],
    ["AWB", "PACKING_LIST"],
    ["BILL_OF_LADING", "PACKING_LIST"],
  ])("are the %s and the %s it was held against", (paper, partner) => {
    expect(papersThatDiffer(result([partner, paper], "fail"))).toEqual({
      paper,
      partner,
    });
  });

  it.each<[string, CheckResult]>([
    [
      "Business Central on both sides",
      result(["BUSINESS_CENTRAL", "BUSINESS_CENTRAL"], "fail"),
    ],
    [
      "a paper held against Business Central",
      result(["SALES_INVOICE", "BUSINESS_CENTRAL"], "fail"),
    ],
    [
      "Business Central held against a paper",
      result(["BUSINESS_CENTRAL", "SALES_INVOICE"], "fail"),
    ],
    ["no sides", unnamed("fail")],
    ["a paper of a vendor", result(["VENDOR_PI", "VENDOR_INVOICE"], "fail")],
    ["an earlier paper", result(["DELIVERY_ORDER", "PACKING_LIST"], "fail")],
    [
      "a later paper that has no words here",
      result(["PACKING_LIST", "IMPORT_PERMIT"], "fail"),
    ],
  ])("are none for a result with %s", (_, check) => {
    expect(papersThatDiffer(check)).toBeNull();
  });
});
