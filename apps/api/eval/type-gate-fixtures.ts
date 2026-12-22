import type { ClassifiedDocumentType } from "@orderpilot/shared";
import type { TypeExpectation } from "./type-catalogue.js";
import type { TypeResult } from "./type-gate.js";

// A table of 70 type cases written out by hand, for the tests of the gate and
// the report: no file is read, so a test changes one thing at a time.

type Row = readonly [string, TypeResult["set"], ClassifiedDocumentType];

const many = (
  n: number,
  prefix: string,
  set: TypeResult["set"],
  type: ClassifiedDocumentType,
): Row[] =>
  Array.from({ length: n }, (_, i) => [
    `types/${set}/${prefix}-${String(i + 1)}`,
    set,
    type,
  ]);

const ROWS: readonly Row[] = [
  ...many(40, "holdout-po", "holdout", "CUSTOMER_PO"),
  ...many(5, "holdout-pi", "holdout", "PROFORMA_INVOICE"),
  ...many(5, "holdout-pl", "holdout", "PACKING_LIST"),
  ...many(5, "holdout-inv", "holdout", "SALES_INVOICE"),
  ...many(5, "po", "demo", "CUSTOMER_PO"),
  ...many(3, "pi", "demo", "PROFORMA_INVOICE"),
  ...many(2, "pl", "demo", "PACKING_LIST"),
  ...many(1, "invoice", "demo", "SALES_INVOICE"),
  ["types/fixture/synthetic-po-chromium", "fixture", "CUSTOMER_PO"],
  ["types/fixture/type-awb", "fixture", "AWB"],
  ["types/fixture/type-bill-of-lading", "fixture", "BILL_OF_LADING"],
  ["types/fixture/type-other", "fixture", "OTHER"],
];

export const AWB_ID = "types/fixture/type-awb";
export const FIRST_PI_ID = "types/holdout/holdout-pi-1";
export const FIRST_PO_ID = "types/holdout/holdout-po-1";

export const HAND_EXPECTATION: TypeExpectation = {
  caseIds: ROWS.map(([id]) => id),
  typeById: Object.fromEntries(ROWS.map(([id, , type]) => [id, type])),
  setById: Object.fromEntries(ROWS.map(([id, set]) => [id, set])),
  requiredTypes: [
    "CUSTOMER_PO",
    "PROFORMA_INVOICE",
    "SALES_INVOICE",
    "PACKING_LIST",
    "AWB",
    "BILL_OF_LADING",
    "OTHER",
  ],
  holdoutPerType: {
    CUSTOMER_PO: 40,
    PROFORMA_INVOICE: 5,
    PACKING_LIST: 5,
    SALES_INVOICE: 5,
  },
};

/** Every case read at its true type, at 0.95. */
export function allRight(): TypeResult[] {
  return ROWS.map(([caseId, set, type]) => ({
    caseId,
    set,
    expected: type,
    given: { type, confidence: 0.95 },
    error: null,
  }));
}

/** The same table with one case read as another type at a confidence. */
export function withWrong(
  caseId: string,
  given: ClassifiedDocumentType,
  confidence: number,
  results: readonly TypeResult[] = allRight(),
): TypeResult[] {
  return results.map((r) =>
    r.caseId === caseId ? { ...r, given: { type: given, confidence } } : r,
  );
}
