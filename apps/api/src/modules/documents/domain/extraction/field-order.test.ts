import { describe, expect, it } from "vitest";
import {
  ONE_PIECE_KINDS,
  SINGLE_ROW_KEYS,
  groupOf,
  readingRank,
  reviewOrder,
  type OrderFacts,
} from "./field-order.js";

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
      .sort(reviewOrder)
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
    expect(again.sort(reviewOrder).map((f) => f.key)).toEqual(names);
  });

  it("reads the header, then each line by index, then the totals", () => {
    const ranks = [
      readingRank("customerName", null),
      readingRank("shipTo", null),
      readingRank("buyerContact", null),
      readingRank("lines.partNumber", 0),
      readingRank("lines.amount", 0),
      readingRank("lines.partNumber", 1),
      readingRank("subtotal", null),
      readingRank("total", null),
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
      "lines.partNumber",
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
