import {
  ROLES,
  exceptionSchema,
  type Role,
  type UnmaskedCheckException,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { maskAmount } from "../../governance/domain/masking.js";
import { searchTextOf, toExceptionView } from "./exception-view.js";

/** A price exception as the queue builds it from the synthetic data, before masking. */
const PRICE: UnmaskedCheckException = {
  id: "EXC-20261001-0001",
  orderNo: "SO-0069",
  customerNo: "C-0001",
  customerName: "Synthetic customer",
  ruleId: "mock.sample-price",
  ruleLabel: "Unit price on the PI against the PO (sample result)",
  summary: "Item I-0075: the PI's unit price differs from the PO's",
  expected: "61.20",
  actual: "64.80",
  difference: "3.60 USD a unit",
  tolerance: { label: "Price difference in USD (sample value)", value: "0.00" },
  fixBy: "SUPPORT",
  state: "OPEN",
  openedAt: "2026-10-01T04:00:00.000Z",
};

const QUANTITY: UnmaskedCheckException = {
  ...PRICE,
  id: "EXC-20261002-0001",
  orderNo: "SO-0045",
  ruleId: "mock.sample-quantity",
  ruleLabel: "Packing list quantity against the PO (sample result)",
  summary: "Item I-0202: the packing list says 138, the PO says 153",
  expected: "153",
  actual: "138",
  difference: "15 units fewer than the PO",
  tolerance: {
    label: "Quantity difference in units (sample value)",
    value: "0",
  },
};

const SHIPPING: UnmaskedCheckException = {
  ...PRICE,
  id: "EXC-20261110-0001",
  orderNo: "SO-0050",
  ruleId: "mock.sample-awb-due",
  ruleLabel: "Shipping document received on time (sample result)",
  summary: "The AWB was due on 2026-11-09 and has not arrived",
  expected: "Received by 2026-11-09",
  actual: "Not received",
  difference: "2 days late",
  tolerance: { label: "Days late (sample value)", value: "0" },
  fixBy: "LOGISTICS",
};

const VALUES = ["expected", "actual", "difference"] as const;

const HIDDEN = {
  field: "item.unitPrice",
  classification: "confidential",
  masked: true,
  value: null,
  reason: "price",
};

/** The roles area 4's amount rule hides money from (#275). */
const NO_PRICES: readonly Role[] = ["WAREHOUSE", "LOGISTICS", "SYSTEM_ADMIN"];

describe("an exception as the person asking may see it (#291)", () => {
  it("masks a price check's values with area 4's amount rule, and still fits the contract", () => {
    for (const role of ROLES) {
      const view = toExceptionView(PRICE, role);
      for (const name of VALUES) {
        expect(view[name], `${role} ${name}`).toEqual(
          maskAmount(role, PRICE[name]),
        );
      }
      expect(exceptionSchema.parse(view), role).toEqual(view);
    }
  });

  it("hides a price check's values from Warehouse, Logistics and the System admin, and shows them to the roles that work with pricing", () => {
    for (const role of ROLES) {
      const view = toExceptionView(PRICE, role);
      for (const name of VALUES) {
        expect(view[name], `${role} ${name}`).toEqual(
          NO_PRICES.includes(role)
            ? HIDDEN
            : { ...HIDDEN, masked: false, value: PRICE[name], reason: null },
        );
      }
    }
  });

  it("shows a quantity and a shipping date to every role, since neither is money", () => {
    for (const role of ROLES) {
      for (const row of [QUANTITY, SHIPPING]) {
        const view = toExceptionView(row, role);
        for (const name of VALUES) {
          expect(view[name], `${role} ${row.ruleId} ${name}`).toEqual({
            field: `exception.${name}`,
            classification: "internal",
            masked: false,
            value: row[name],
            reason: null,
          });
        }
        expect(exceptionSchema.parse(view), role).toEqual(view);
      }
    }
  });

  it("treats the values of a rule it does not know as money, so a new check is masked until it is named as carrying none", () => {
    const unknown = { ...QUANTITY, ruleId: "area3.new-rule" };
    for (const role of ROLES) {
      const view = toExceptionView(unknown, role);
      for (const name of VALUES) {
        expect(view[name], `${role} ${name}`).toEqual(
          maskAmount(role, unknown[name]),
        );
      }
    }
    expect(toExceptionView(unknown, "WAREHOUSE").expected).toEqual(HIDDEN);
  });

  it("hides a price check's values from a missing or unknown role, so a mistake upstream hides a figure and never shows one", () => {
    const viewers: [string, unknown][] = [
      ["null", null],
      ["undefined", undefined],
      ["an empty name", ""],
      ["a name in lower case", "support"],
      ["a name that is no role", "ADMIN"],
      ["a number", 7],
      ["an object", {}],
    ];
    for (const [label, viewer] of viewers) {
      const view = toExceptionView(PRICE, viewer);
      for (const name of VALUES) {
        expect(view[name], `${label} ${name}`).toEqual(HIDDEN);
      }
    }
  });

  it("masks with the role it is given, never the role that should fix it", () => {
    const fixedByWarehouse = { ...PRICE, fixBy: "WAREHOUSE" as const };
    expect(toExceptionView(fixedByWarehouse, "SUPPORT").actual.masked).toBe(
      false,
    );
    expect(toExceptionView(PRICE, "WAREHOUSE").actual).toEqual(HIDDEN);
  });

  it("keeps every other field as it was, summary and tolerance too, and leaves its input alone", () => {
    const names: readonly string[] = VALUES;
    const others = (value: object) =>
      Object.fromEntries(
        Object.entries(value).filter(([key]) => !names.includes(key)),
      );
    for (const row of [PRICE, QUANTITY, SHIPPING]) {
      const before = structuredClone(row);
      const view = toExceptionView(row, "WAREHOUSE");
      expect(others(view), row.ruleId).toEqual(others(row));
      expect(Object.keys(view).sort(), row.ruleId).toEqual(
        Object.keys(row).sort(),
      );
      expect(row, row.ruleId).toEqual(before);
    }
  });
});

describe("what the queue's search reads of an exception (#291)", () => {
  it("reads the order, the customer, the check and the summary, in lower case", () => {
    const text = searchTextOf(toExceptionView(PRICE, "WAREHOUSE"));
    for (const word of [
      "so-0069",
      "c-0001",
      "synthetic customer",
      "unit price on the pi",
      "item i-0075",
    ]) {
      expect(text, word).toContain(word);
    }
  });

  it("reads the values the person asking may see", () => {
    const text = searchTextOf(toExceptionView(PRICE, "SUPPORT"));
    for (const name of VALUES) {
      expect(text, name).toContain(PRICE[name].toLowerCase());
    }
    expect(searchTextOf(toExceptionView(SHIPPING, "WAREHOUSE"))).toContain(
      "not received",
    );
  });

  it("reads no value that is hidden from them, so a hidden figure cannot be found by typing it", () => {
    const text = searchTextOf(toExceptionView(PRICE, "WAREHOUSE"));
    for (const figure of ["61.20", "64.80", "3.60"]) {
      expect(text, figure).not.toContain(figure);
    }
    expect(text).not.toContain("null");
  });

  it("never reads the tolerance or the record's own number, as before", () => {
    const text = searchTextOf(toExceptionView(QUANTITY, "SUPPORT"));
    expect(text).not.toContain("exc-20261002-0001");
    expect(text).not.toContain("sample value");
  });
});
