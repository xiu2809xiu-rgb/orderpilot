import type { CheckException } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { exceptionExports } from "./exceptionExports";

const HIDDEN_PRICE = {
  field: "item.unitPrice",
  classification: "confidential",
  masked: true,
  value: null,
  reason: "price",
} as const;

const price = (value: string) =>
  ({ ...HIDDEN_PRICE, masked: false, value, reason: null }) as const;

const row: CheckException = {
  id: "EXC-20261001-0001",
  orderNo: "SO-0069",
  customerNo: "C-0001",
  customerName: "Synthetic customer",
  ruleId: "mock.sample-price",
  ruleLabel: "Unit price on the PI against the PO (sample result)",
  summary: "Item I-0075: the PI's unit price differs from the PO's",
  expected: price("61.20"),
  actual: price("64.80"),
  difference: price("3.60 USD a unit"),
  tolerance: { label: "Price difference in USD (sample value)", value: "0.00" },
  fixBy: "SUPPORT",
  state: "OPEN",
  openedAt: "2026-10-01T04:00:00.000Z",
};

const hidden: CheckException = {
  ...row,
  expected: HIDDEN_PRICE,
  actual: HIDDEN_PRICE,
  difference: HIDDEN_PRICE,
};

describe("what a file of the exceptions queue writes (#291)", () => {
  const files = exceptionExports("Hidden");

  it("writes the values the person may see as they are", () => {
    expect(files.discrepancy(row)).toBe(
      "Item I-0075: the PI's unit price differs from the PO's (3.60 USD a unit)",
    );
    expect(files.expected(row)).toBe("61.20");
    expect(files.actual(row)).toBe("64.80");
  });

  it("writes the word for hidden where the server masked a value, never a blank or null", () => {
    expect(files.discrepancy(hidden)).toBe(
      "Item I-0075: the PI's unit price differs from the PO's (Hidden)",
    );
    expect(files.expected(hidden)).toBe("Hidden");
    expect(files.actual(hidden)).toBe("Hidden");
  });

  it("writes a shown value that is empty as empty, not as hidden", () => {
    const blank = { ...row, actual: { ...row.actual, value: "" } };
    expect(files.actual(blank)).toBe("");
  });
});
