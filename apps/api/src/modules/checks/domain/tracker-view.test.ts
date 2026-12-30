import {
  ROLES,
  trackerOrderSchema,
  type Role,
  type UnmaskedTrackerOrder,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { maskAmount } from "../../governance/domain/masking.js";
import { amountHiddenFrom, toTrackerOrderView } from "./tracker-view.js";

/** A row as the tracker builds it from the synthetic data, before masking. */
const ROW: UnmaskedTrackerOrder = {
  orderNo: "SO-0045",
  externalDocumentNo: "PO-0045",
  customerNo: "C-0001",
  customerName: "Synthetic customer",
  status: { code: "sample-short", label: "Packing list differs from the PO" },
  ownerRole: "SUPPORT",
  overdue: {
    overdue: true,
    daysOverdue: 3,
    reason: "AWB was due on 1 Dec 2026",
  },
  openExceptions: 1,
  shipmentDate: null,
  orderDate: "2026-10-01",
  amount: "31406.97",
  currencyCode: "USD",
};

const HIDDEN = {
  field: "item.unitPrice",
  classification: "confidential",
  masked: true,
  value: null,
  reason: "price",
};
const SHOWN = { ...HIDDEN, masked: false, value: "31406.97", reason: null };

/** The roles area 4's amount rule hides an order's value from (#275). */
const NO_PRICES: readonly Role[] = ["WAREHOUSE", "LOGISTICS", "SYSTEM_ADMIN"];

describe("a tracker row as the person asking may see it (#291)", () => {
  it("masks the value with area 4's amount rule, and still fits the contract", () => {
    for (const role of ROLES) {
      const view = toTrackerOrderView(ROW, role);
      expect(view.amount, role).toEqual(maskAmount(role, "31406.97"));
      expect(trackerOrderSchema.parse(view), role).toEqual(view);
    }
  });

  it("hides it from Warehouse, Logistics and the System admin, and shows it to the roles that work with pricing", () => {
    for (const role of ROLES) {
      const hidden = NO_PRICES.includes(role);
      expect(toTrackerOrderView(ROW, role).amount, role).toEqual(
        hidden ? HIDDEN : SHOWN,
      );
      expect(amountHiddenFrom(role), role).toBe(hidden);
    }
  });

  it("hides it from a missing or unknown role, so a mistake upstream hides a figure and never shows one", () => {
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
      expect(toTrackerOrderView(ROW, viewer).amount, label).toEqual(HIDDEN);
      expect(amountHiddenFrom(viewer), label).toBe(true);
    }
  });

  it("masks with the role it is given, never the role that holds the order", () => {
    const heldByWarehouse = { ...ROW, ownerRole: "WAREHOUSE" as const };
    expect(toTrackerOrderView(heldByWarehouse, "SUPPORT").amount).toEqual(
      SHOWN,
    );
    expect(toTrackerOrderView(ROW, "WAREHOUSE").amount).toEqual(HIDDEN);
  });

  it("keeps every other field as it was, and leaves its input alone", () => {
    const before = structuredClone(ROW);
    const view: Record<string, unknown> = {
      ...toTrackerOrderView(ROW, "WAREHOUSE"),
    };
    const plain: Record<string, unknown> = { ...ROW };
    delete view.amount;
    delete plain.amount;
    expect(view).toEqual(plain);
    expect(ROW).toEqual(before);
  });

  it("sends no value for a row that has none", () => {
    const noValue: UnmaskedTrackerOrder = { ...ROW };
    delete noValue.amount;
    expect("amount" in toTrackerOrderView(noValue, "SUPPORT")).toBe(false);
  });
});
