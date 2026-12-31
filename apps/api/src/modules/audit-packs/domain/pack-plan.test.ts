import type { AuditPackLeftOut } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { MOST_BYTES, MOST_FILES, contentsOf } from "./pack-plan.js";
import type { PackOrder, PackPaper, PackPlan } from "./pack-types.js";

function paper(file: PackPaper["file"]): PackPaper {
  return {
    type: "CUSTOMER_PO",
    number: "4100",
    orderNo: "SO-0001",
    cameIn: new Date("2026-12-01T02:00:00Z"),
    due: null,
    checked: null,
    file,
  };
}
const fileOf = (byteSize: number) =>
  paper({ extension: "pdf", byteSize, read: () => Promise.resolve(null) });
const without = (leftOut: AuditPackLeftOut) => paper({ leftOut });

function planOf(
  papers: readonly PackPaper[] | null,
  loose: readonly PackPaper[] = [],
): PackPlan {
  const order: PackOrder = {
    orderNo: "SO-0001",
    customerNo: "C-0001",
    customerName: "Quillon Harbour Traders",
    poNo: "4100",
    orderDate: "2026-12-01",
    currencyCode: "USD",
    total: {
      field: "order.amount",
      classification: "confidential",
      masked: false,
      value: "10.00",
      reason: null,
    },
    status: null,
    papers: papers ?? [],
  };
  return {
    scope: { kind: "month", value: "2026-12" },
    title: "December 2026",
    orders: papers === null ? [] : [order],
    loose,
  };
}

describe("what a pack would hold", () => {
  it("counts its files, and by reason the papers without one", () => {
    const plan = planOf(
      [fileOf(10), without("NO_FILE"), without("PRICES"), paper(null)],
      [fileOf(20), without("NO_FILE")],
    );
    expect(contentsOf(plan)).toEqual({
      scope: { kind: "month", value: "2026-12" },
      title: "December 2026",
      orders: 1,
      files: 2,
      // One that is only expected is neither.
      leftOut: [
        { why: "NO_FILE", papers: 2 },
        { why: "PRICES", papers: 1 },
      ],
      state: "ready",
    });
  });

  it.each([
    [
      "ready with an order that has no paper, whose index still says so",
      planOf([]),
      "ready",
    ],
    [
      "ready with a paper that has no file",
      planOf(null, [without("NO_FILE")]),
      "ready",
    ],
    ["empty with neither", planOf(null), "empty"],
    [
      "ready with as many files as one may hold",
      planOf(
        null,
        Array.from({ length: MOST_FILES }, () => fileOf(1)),
      ),
      "ready",
    ],
    [
      "too large with one more",
      planOf(
        null,
        Array.from({ length: MOST_FILES + 1 }, () => fileOf(1)),
      ),
      "too_large",
    ],
    [
      "ready with as many bytes as one may hold",
      planOf([fileOf(MOST_BYTES - 1)], [fileOf(1)]),
      "ready",
    ],
    [
      "too large with one more byte",
      planOf([fileOf(MOST_BYTES)], [fileOf(1)]),
      "too_large",
    ],
  ] as const)("is %s", (_name, plan, state) => {
    expect(contentsOf(plan).state).toBe(state);
  });
});
