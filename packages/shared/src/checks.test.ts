import { describe, expect, it } from "vitest";
import { DEFAULT_ROLE_PERMISSIONS } from "./permissions.js";
import {
  KPI_IDS,
  checkCompletedSchema,
  checkResultSchema,
  exceptionSchema,
  kpiSetSchema,
  trackerOrderSchema,
  trackerQuerySchema,
  unmaskedExceptionSchema,
  unmaskedTrackerOrderSchema,
} from "./checks.js";
import { ROLES } from "./roles.js";

/** A tracker row as the server builds it, before anything is masked. */
const TRACKER_ROW = {
  orderNo: "SO-0045",
  externalDocumentNo: "PO-0045",
  customerNo: "C-0001",
  customerName: "Synthetic customer",
  status: { code: "sample-short", label: "Packing list differs from the PO" },
  ownerRole: "SUPPORT",
  overdue: { overdue: false, daysOverdue: 0, reason: null },
  openExceptions: 0,
  shipmentDate: null,
  orderDate: "2026-10-01",
  amount: "31406.97",
  currencyCode: "USD",
};

/** A price exception as the server builds it, before anything is masked. */
const EXCEPTION_ROW = {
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

const HIDDEN_PRICE = {
  field: "item.unitPrice",
  classification: "confidential",
  masked: true,
  value: null,
  reason: "price",
};

describe("area 3 contracts", () => {
  it("reports a check to area 2 as data, with no instruction in it", () => {
    const parsed = checkCompletedSchema.parse({
      event: "check.completed",
      orderNo: "SO-1",
      ruleId: "mock.sample",
      outcome: "fail",
      resultId: "r-1",
      evidence: [],
    });
    expect(Object.keys(parsed).sort()).toEqual([
      "event",
      "evidence",
      "orderNo",
      "outcome",
      "resultId",
      "ruleId",
    ]);
  });

  it("holds exactly Spectra's five measures", () => {
    expect(KPI_IDS).toHaveLength(5);
    const measures = KPI_IDS.map((id) => ({
      id,
      label: id,
      unit: "u",
      manual: 2,
      withOrderPilot: 1,
      lowerIsBetter: true,
      definition: "d",
    }));
    expect(
      kpiSetSchema.parse({ labEstimate: true, note: "n", measures }).measures,
    ).toHaveLength(5);
    expect(() =>
      kpiSetSchema.parse({ labEstimate: false, note: "n", measures }),
    ).toThrow();
  });

  it("pages the tracker from page 1 and refuses an unknown sort column", () => {
    expect(trackerQuerySchema.parse({}).page).toBe(1);
    expect(() => trackerQuerySchema.parse({ sort: "status" })).toThrow();
  });

  it("sends a tracker row's value as a masked field, and keeps the plain figure for the server only (#291)", () => {
    expect(unmaskedTrackerOrderSchema.parse(TRACKER_ROW).amount).toBe(
      "31406.97",
    );
    expect(trackerOrderSchema.safeParse(TRACKER_ROW).success).toBe(false);
    const hidden = {
      field: "item.unitPrice",
      classification: "confidential",
      masked: true,
      value: null,
      reason: "price",
    };
    expect(
      trackerOrderSchema.parse({ ...TRACKER_ROW, amount: hidden }).amount,
    ).toEqual(hidden);
    const noValue: Record<string, unknown> = { ...TRACKER_ROW };
    delete noValue.amount;
    expect(trackerOrderSchema.parse(noValue).amount).toBeUndefined();
  });

  it("sends an exception's expected, found and difference values as masked fields, and keeps them plain for the server only (#291)", () => {
    const plain = unmaskedExceptionSchema.parse(EXCEPTION_ROW);
    expect([plain.expected, plain.actual, plain.difference]).toEqual([
      "61.20",
      "64.80",
      "3.60 USD a unit",
    ]);
    expect(exceptionSchema.safeParse(EXCEPTION_ROW).success).toBe(false);
    const sent = {
      ...EXCEPTION_ROW,
      expected: HIDDEN_PRICE,
      actual: HIDDEN_PRICE,
      difference: HIDDEN_PRICE,
    };
    expect(exceptionSchema.parse(sent)).toEqual(sent);
    // Each value on its own: one plain figure left in is a leak.
    for (const name of ["expected", "actual", "difference"] as const) {
      expect(
        exceptionSchema.safeParse({ ...sent, [name]: EXCEPTION_ROW[name] })
          .success,
        name,
      ).toBe(false);
    }
  });

  it("opens the area 3 permissions to some roles and keeps them off the admin", () => {
    expect(DEFAULT_ROLE_PERMISSIONS.SUPPORT).toContain("exceptions.read");
    expect(DEFAULT_ROLE_PERMISSIONS.MANAGEMENT).toContain("insights.read");
    expect(DEFAULT_ROLE_PERMISSIONS.SYSTEM_ADMIN).not.toContain("tracker.read");
    for (const role of ROLES) {
      expect(DEFAULT_ROLE_PERMISSIONS[role].length).toBeGreaterThan(0);
    }
  });

  it("accepts a result with no poVersionNo, with null and with 2", () => {
    const result = {
      id: "r-1",
      ruleId: "mock.sample",
      ruleLabel: "Sample",
      orderNo: "SO-20261108-0001",
      outcome: "pass",
      expected: "1",
      actual: "1",
      tolerance: { label: "Quantity", value: "0" },
      evidence: [],
      checkedAt: "2026-11-08T09:00:00.000Z",
    };
    for (const extra of [{}, { poVersionNo: null }, { poVersionNo: 2 }])
      expect(checkResultSchema.safeParse({ ...result, ...extra }).success).toBe(
        true,
      );
  });

  it("refuses a result on PO version 0", () => {
    expect(
      checkResultSchema.safeParse({
        id: "r-1",
        ruleId: "mock.sample",
        ruleLabel: "Sample",
        orderNo: "SO-20261108-0001",
        outcome: "pass",
        expected: "1",
        actual: "1",
        tolerance: { label: "Quantity", value: "0" },
        evidence: [],
        checkedAt: "2026-11-08T09:00:00.000Z",
        poVersionNo: 0,
      }).success,
    ).toBe(false);
  });
});
