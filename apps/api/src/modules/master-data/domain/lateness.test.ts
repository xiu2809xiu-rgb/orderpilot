import { describe, expect, it } from "vitest";
import { byExpected, byLateness, deliveryDaysOverdue } from "./lateness.js";

const po = (
  expectedReceiptDate: string,
  status: "open" | "received" = "open",
) => ({ status, expectedReceiptDate });

describe("how late a delivery is", () => {
  it("counts the days since it was expected, over the end of a year too", () => {
    expect(deliveryDaysOverdue(po("2026-12-27"), "2026-12-28")).toBe(1);
    expect(deliveryDaysOverdue(po("2026-12-29"), "2027-01-03")).toBe(5);
  });

  it("is not late on the day it is expected, nor before it", () => {
    expect(deliveryDaysOverdue(po("2026-12-28"), "2026-12-28")).toBe(0);
    expect(deliveryDaysOverdue(po("2027-01-04"), "2026-12-28")).toBe(0);
  });

  it("is not late once the goods are in", () => {
    expect(
      deliveryDaysOverdue(po("2026-12-01", "received"), "2026-12-28"),
    ).toBe(0);
  });

  it("puts the delivery expected first on top", () => {
    const dates = ["2027-01-04", "2026-12-23", "2026-12-28"].map((day) =>
      po(day),
    );
    expect(dates.sort(byExpected).map((p) => p.expectedReceiptDate)).toEqual([
      "2026-12-23",
      "2026-12-28",
      "2027-01-04",
    ]);
  });
});

describe("which order comes first", () => {
  const order = (
    orderNo: string,
    daysOverdue: number,
    shipmentDate: string | null,
  ) => ({
    orderNo,
    shipmentDate,
    overdue: daysOverdue > 0 ? { daysOverdue } : null,
  });

  it("puts the longest wait first, then what ships soonest, then those with no date", () => {
    const orders = [
      order("SO-4", 0, null),
      order("SO-3", 0, "2027-01-20"),
      order("SO-1", 2, "2027-02-01"),
      order("SO-5", 0, "2027-01-06"),
      order("SO-2", 9, null),
    ];
    expect(orders.sort(byLateness).map((o) => o.orderNo)).toEqual([
      "SO-2",
      "SO-1",
      "SO-5",
      "SO-3",
      "SO-4",
    ]);
  });

  it("falls back to the number, so that two equal orders never swap", () => {
    const orders = [
      order("SO-2", 0, "2027-01-06"),
      order("SO-1", 0, "2027-01-06"),
    ];
    expect(orders.sort(byLateness).map((o) => o.orderNo)).toEqual([
      "SO-1",
      "SO-2",
    ]);
  });
});
