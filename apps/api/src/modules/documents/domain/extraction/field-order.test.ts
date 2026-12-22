import {
  DOCUMENT_FIELD_SETS,
  READABLE_DOCUMENT_TYPES,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  ONE_PIECE_KINDS,
  SINGLE_ROW_KEYS,
  groupOf,
  readingRank,
  reviewOrder,
  type OrderFacts,
} from "./field-order.js";

const PO = DOCUMENT_FIELD_SETS.CUSTOMER_PO;

const field = (
  patch: Partial<OrderFacts> & Pick<OrderFacts, "key">,
): OrderFacts => ({
  lineIndex: null,
  required: false,
  value: "x",
  confidence: 0.95,
  uncertain: false,
  ...patch,
});

describe("the order of a review", () => {
  it("puts required empty fields first, then uncertain ones from the lowest confidence up, then the rest, ties in reading order", () => {
    const table: readonly OrderFacts[] = [
      field({ key: "total" }),
      field({ key: "poDate", confidence: 0.8, uncertain: true }),
      field({
        key: "poNumber",
        required: true,
        value: null,
        confidence: 0,
        uncertain: true,
      }),
      field({ key: "customerName" }),
      field({ key: "currency", confidence: 0.5, uncertain: true }),
      field({ key: "customerNumber", confidence: 0.8, uncertain: true }),
      field({
        key: "lines.partNumber",
        lineIndex: 0,
        required: true,
        value: null,
        confidence: 0,
        uncertain: true,
      }),
      // Empty but not required: it is only uncertain.
      field({ key: "billTo", value: null, confidence: 0.4, uncertain: true }),
    ];
    const names = [...table]
      .reverse()
      .sort(reviewOrder(PO))
      .map((f) => f.key);
    expect(names).toEqual([
      "poNumber",
      "lines.partNumber",
      "billTo",
      "currency",
      "customerNumber",
      "poDate",
      "customerName",
      "total",
    ]);
    // The order does not depend on how the fields arrive.
    const again = [3, 7, 0, 5, 1, 6, 4, 2].flatMap((n) => table[n] ?? []);
    expect(again.sort(reviewOrder(PO)).map((f) => f.key)).toEqual(names);
  });

  it("reads the header, then each line by index, then the totals", () => {
    const ranks = [
      readingRank(PO, "customerName", null),
      readingRank(PO, "shipTo", null),
      readingRank(PO, "buyerContact", null),
      readingRank(PO, "lines.partNumber", 0),
      readingRank(PO, "lines.amount", 0),
      readingRank(PO, "lines.partNumber", 1),
      readingRank(PO, "subtotal", null),
      readingRank(PO, "total", null),
    ];
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(new Set(ranks).size).toBe(ranks.length);
    expect(groupOf("poNumber")).toBe("header");
    expect(groupOf("lines.unitPrice")).toBe("lines");
    expect(groupOf("freight")).toBe("totals");
  });

  it("names the single-row keys and the one-piece kinds", () => {
    expect([...SINGLE_ROW_KEYS].sort()).toEqual([
      "buyerContact",
      "customerNumber",
      "incoterms",
      "invoiceNumber",
      "lines.partNumber",
      "packingListNumber",
      "piNumber",
      "poNumber",
    ]);
    expect([...ONE_PIECE_KINDS].sort()).toEqual([
      "currency",
      "date",
      "money",
      "quantity",
    ]);
  });
});

describe("the order of a review, by set (A-2)", () => {
  it("puts every key in one group in every set, so the group is a function of the key", () => {
    for (const type of READABLE_DOCUMENT_TYPES) {
      const set = DOCUMENT_FIELD_SETS[type];
      for (const key of set.headerKeys) expect(groupOf(key)).toBe("header");
      for (const key of set.lineFieldKeys) expect(groupOf(key)).toBe("lines");
      for (const key of set.totalKeys) expect(groupOf(key)).toBe("totals");
    }
    for (const key of ["amountDue", "balanceDue", "totalQuantity"] as const) {
      expect(groupOf(key)).toBe("totals");
    }
    for (const key of ["piNumber", "invoiceDate", "dueDate"] as const) {
      expect(groupOf(key)).toBe("header");
    }
  });

  it("reads each set in its own order: header, lines by index, totals", () => {
    for (const type of READABLE_DOCUMENT_TYPES) {
      const set = DOCUMENT_FIELD_SETS[type];
      const ranks = [
        ...set.headerKeys.map((key) => readingRank(set, key, null)),
        ...[0, 1].flatMap((line) =>
          set.lineFieldKeys.map((key) => readingRank(set, key, line)),
        ),
        ...set.totalKeys.map((key) => readingRank(set, key, null)),
      ];
      expect(ranks, type).toEqual([...ranks].sort((a, b) => a - b));
      expect(new Set(ranks).size, type).toBe(ranks.length);
    }
  });

  it("sorts a packing list's total quantity after its lines, and the PI's due amounts after its total", () => {
    const packing = DOCUMENT_FIELD_SETS.PACKING_LIST;
    const facts = (key: OrderFacts["key"], lineIndex: number | null) =>
      field({ key, lineIndex });
    expect(
      [
        facts("totalQuantity", null),
        facts("lines.quantity", 0),
        facts("packingListNumber", null),
      ]
        .sort(reviewOrder(packing))
        .map((f) => f.key),
    ).toEqual(["packingListNumber", "lines.quantity", "totalQuantity"]);
    const pi = DOCUMENT_FIELD_SETS.PROFORMA_INVOICE;
    expect(
      [
        facts("balanceDue", null),
        facts("amountDue", null),
        facts("total", null),
      ]
        .sort(reviewOrder(pi))
        .map((f) => f.key),
    ).toEqual(["total", "amountDue", "balanceDue"]);
  });
});
