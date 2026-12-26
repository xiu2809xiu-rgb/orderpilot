import type { OrderMatchRow } from "@orderpilot/shared";
import { orderMatchRowSchema } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type {
  PoMatchCustomer,
  PoMatchItem,
} from "../../master-data/po-master-lists.js";
import { buildOrderMatches, type MatchableOrder } from "./order-matches.js";
import { PoMasterMatcher } from "./po-master-match.js";

const customers: PoMatchCustomer[] = [
  { no: "C-0001", name: "Vellamar Network Stores" },
  { no: "C-0002", name: "Vellamar Network Stores Pte" },
  { no: "C-0003", name: "Orchid Trading" },
];
const items: PoMatchItem[] = [
  {
    no: "I-0001",
    partNumber: "AB-100",
    vendorItemNo: "V-100",
    description: "Mechanical keyboard wireless",
  },
  {
    no: "I-0002",
    partNumber: "AB-200",
    vendorItemNo: "V-200",
    description: "Mechanical keyboard, wireless",
  },
  {
    no: "A-1",
    partNumber: "AB-300",
    vendorItemNo: "V-300",
    description: "Optical mouse",
  },
];
const matcher = new PoMasterMatcher(customers, items);

function order(over: Partial<MatchableOrder> = {}): MatchableOrder {
  return {
    customerNo: "C-0001",
    customerName: "Vellamar Network Stores",
    lines: [
      {
        lineNo: 2,
        itemNo: "I-0002",
        description: "Mechanical keyboard, wireless",
      },
      {
        lineNo: 1,
        itemNo: "I-0001",
        description: "Mechanical keyboard wireless",
      },
    ],
    ...over,
  };
}

const rowAt = (rows: OrderMatchRow[], i: number): OrderMatchRow => {
  const row = rows[i];
  if (!row) throw new Error(`no row ${String(i)}`);
  return row;
};

describe("buildOrderMatches", () => {
  it("buildOrderMatches gives the customer row first and one row per line", () => {
    const rows = buildOrderMatches(order(), matcher);
    expect(rows.map((r) => [r.kind, r.lineNo, r.matchedNo])).toEqual([
      ["customer", null, "C-0001"],
      ["item", 1, "I-0001"],
      ["item", 2, "I-0002"],
    ]);
    expect(rowAt(rows, 0).possibleMatches.map((p) => p.no)).toEqual(["C-0002"]);
    expect(rowAt(rows, 1).possibleMatches.map((p) => p.no)).toEqual(["I-0002"]);
  });

  it("buildOrderMatches gives one row per line when the same item is twice", () => {
    const rows = buildOrderMatches(
      order({
        lines: [
          { lineNo: 1, itemNo: "I-0001", description: "x" },
          { lineNo: 2, itemNo: "I-0001", description: "x" },
        ],
      }),
      matcher,
    );
    expect(rows).toHaveLength(3);
  });

  it("buildOrderMatches matches on the number, trimmed and case-insensitive", () => {
    const rows = buildOrderMatches(
      order({
        customerNo: " c-0003 ",
        lines: [{ lineNo: 1, itemNo: "i-0001 ", description: "" }],
      }),
      matcher,
    );
    expect(rowAt(rows, 0)).toMatchObject({
      matchedNo: "C-0003",
      matchedName: "Orchid Trading",
    });
    expect(rowAt(rows, 1)).toMatchObject({
      matchedNo: "I-0001",
      printedName: null,
    });
  });

  it("buildOrderMatches does not match A-1 to A1", () => {
    const rows = buildOrderMatches(
      order({
        lines: [{ lineNo: 1, itemNo: "A1", description: "Optical mouse" }],
      }),
      matcher,
    );
    expect(rowAt(rows, 1).matchedNo).toBeNull();
  });

  it("buildOrderMatches leaves matchedNo null when the number is unknown even if an identical name exists", () => {
    const rows = buildOrderMatches(
      order({ customerNo: "C-9999", customerName: "Orchid Trading" }),
      matcher,
    );
    const customer = rowAt(rows, 0);
    expect(customer.matchedNo).toBeNull();
    expect(customer.matchedName).toBeNull();
    expect(customer.possibleMatches).toEqual([
      { no: "C-0003", name: "Orchid Trading", basis: "name" },
    ]);
  });

  it("buildOrderMatches does not match an item number that is only another item's part number", () => {
    const rows = buildOrderMatches(
      order({
        lines: [
          {
            lineNo: 1,
            itemNo: "AB-100",
            description: "Mechanical keyboard wireless",
          },
        ],
      }),
      matcher,
    );
    expect(rowAt(rows, 1).matchedNo).toBeNull();
  });

  it("buildOrderMatches keeps a row for an unmatched item with its look-alikes", () => {
    const rows = buildOrderMatches(
      order({
        lines: [
          {
            lineNo: 1,
            itemNo: "I-0009",
            description: "Mechanical keyboard wireless",
          },
        ],
      }),
      matcher,
    );
    const row = rowAt(rows, 1);
    expect(row.matchedNo).toBeNull();
    expect(row.printedNo).toBe("I-0009");
    expect(row.possibleMatches.map((p) => p.no).sort()).toEqual([
      "I-0001",
      "I-0002",
    ]);
  });

  it("buildOrderMatches never lists the matched or written number among a row's possibles", () => {
    for (const row of buildOrderMatches(order(), matcher)) {
      const numbers = row.possibleMatches.map((p) => p.no);
      expect(numbers).not.toContain(row.matchedNo);
      expect(numbers).not.toContain(row.printedNo);
    }
  });

  it("buildOrderMatches carries no price field", () => {
    const keys = Object.keys(orderMatchRowSchema.shape).sort();
    for (const row of buildOrderMatches(order(), matcher)) {
      expect(Object.keys(row).sort()).toEqual(keys);
    }
  });
});
