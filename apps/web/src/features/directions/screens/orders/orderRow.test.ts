import type {
  SalesFlow,
  SalesOrderRow,
  TrackerOrder,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { must } from "@/test/must";
import {
  ageInDays,
  isHeldUp,
  isOpen,
  isOverHere,
  isTypedHere,
  isUntracked,
  joinOrders,
  positionOf,
  stageWordKey,
  stepOfStatus,
} from "./orderRow";

const FLOW: SalesFlow = {
  openOrders: 3,
  steps: [
    { id: "poIn", statuses: ["a", "b"], count: 1 },
    { id: "stock", statuses: ["c"], count: 1 },
    { id: "pi", statuses: ["d"], count: 1 },
    { id: "payment", statuses: ["e"], count: 0 },
    { id: "pack", statuses: ["f"], count: 0 },
    { id: "documents", statuses: ["g"], count: 0 },
    { id: "forwarder", statuses: ["h"], count: 0 },
    { id: "customerTold", statuses: ["i"], count: 0 },
    { id: "awbAndPermit", statuses: ["j"], count: 0 },
  ],
};

const order = (
  orderNo: string,
  patch: Partial<SalesOrderRow> = {},
): SalesOrderRow => ({
  orderNo,
  source: "sample",
  captureState: null,
  customerNo: "C-0001",
  customerName: "Customer",
  externalDocumentNo: "PO-1",
  orderDate: "2026-11-10",
  shipmentDate: null,
  workflowStatus: null,
  workflowOwnerRole: null,
  amount: {
    field: "item.unitPrice",
    classification: "confidential",
    masked: true,
    value: null,
    reason: "price",
  },
  currencyCode: "USD",
  shortage: null,
  shortageCount: 0,
  ...patch,
});

const tracked = (
  orderNo: string,
  code: string,
  patch: Partial<TrackerOrder> = {},
): TrackerOrder => ({
  orderNo,
  externalDocumentNo: "PO-1",
  customerNo: "C-0001",
  customerName: "Customer",
  status: { code, label: code },
  ownerRole: "SUPPORT",
  overdue: { overdue: false, daysOverdue: 0, reason: null },
  openExceptions: 0,
  shipmentDate: null,
  orderDate: "2026-11-10",
  // Shown here and masked on the Orders list, so a test can tell which one
  // a joined row took.
  amount: {
    field: "item.unitPrice",
    classification: "confidential",
    masked: false,
    value: "999.00",
    reason: null,
  },
  currencyCode: "USD",
  ...patch,
});

describe("stepOfStatus", () => {
  it("reads the step from the tracker flow", () => {
    expect(stepOfStatus(FLOW, "a")).toBe(1);
    expect(stepOfStatus(FLOW, "c")).toBe(2);
    expect(stepOfStatus(FLOW, "j")).toBe(9);
  });
  it("calls a status the flow does not list a finished order", () => {
    expect(stepOfStatus(FLOW, "closed")).toBe(10);
  });
  it("has no step before the flow is loaded or for an unknown order", () => {
    expect(stepOfStatus(undefined, "a")).toBeNull();
    expect(stepOfStatus(FLOW, null)).toBeNull();
  });
});

describe("joinOrders", () => {
  const rows = joinOrders({
    orders: [order("SO-1"), order("SO-2"), order("SO-3", { source: "stored" })],
    tracker: [
      tracked("SO-1", "c", { openExceptions: 2 }),
      tracked("SO-2", "closed"),
    ],
    toConfirm: new Set(["SO-1"]),
    flow: FLOW,
  });
  const [first, second, third] = rows;

  it("keeps every order of the Orders list, in its order", () => {
    expect(rows.map((row) => row.orderNo)).toEqual(["SO-1", "SO-2", "SO-3"]);
  });
  it("adds what the tracker knows and keeps the masked amount of the Orders list", () => {
    expect(first).toMatchObject({
      ownerRole: "SUPPORT",
      openExceptions: 2,
      toConfirm: true,
      step: 2,
    });
    // The Orders list is the one source of the amount: the tracker's is never read.
    expect(first?.amount.masked).toBe(true);
    expect(first?.amount.value).toBeNull();
  });
  it("leaves a draft the tracker does not know without a step or a team", () => {
    expect(third).toMatchObject({ status: null, ownerRole: null, step: null });
  });
  it("says what is held up and what is open", () => {
    expect(first && isHeldUp(first)).toBe(true);
    expect(second && isHeldUp(second)).toBe(false);
    expect(first && isOpen(first)).toBe(true);
    expect(second && isOpen(second)).toBe(false);
    expect(third && isOpen(third)).toBe(true);
  });
});

describe("ageInDays and positionOf", () => {
  it("counts calendar days and never goes below zero", () => {
    expect(ageInDays("2026-11-10", "2026-11-13")).toBe(3);
    expect(ageInDays("2026-11-13", "2026-11-13")).toBe(0);
    expect(ageInDays("2026-11-20", "2026-11-13")).toBe(0);
  });
  it("finds a step by its tracker id", () => {
    expect(positionOf("poIn")).toBe(1);
    expect(positionOf("awbAndPermit")).toBe(9);
    expect(positionOf("nope")).toBeNull();
  });
});

describe("isUntracked and the stage word", () => {
  const entry = (
    captureState: "draft" | "submitted" | "void" | null,
    source: "stored" | "sample",
    workflowStatus: string | null,
  ) => ({ captureState, source, workflowStatus });

  it("is true for a stored submitted order, whether or not a team holds it", () => {
    expect(isUntracked(entry("submitted", "stored", null))).toBe(true);
    // Area 2 runs it, but the tracker follows only the demo orders (#616).
    expect(
      isUntracked(entry("submitted", "stored", "Waiting for payment")),
    ).toBe(true);
    expect(isTypedHere(entry("submitted", "stored", null))).toBe(true);
    expect(
      isTypedHere(entry("submitted", "stored", "Waiting for payment")),
    ).toBe(false);
  });

  it("is true for a draft and a void order whatever the status, and false for a sample", () => {
    expect(isUntracked(entry("draft", "stored", null))).toBe(true);
    expect(isUntracked(entry("void", "stored", null))).toBe(true);
    expect(isUntracked(entry(null, "sample", null))).toBe(false);
    expect(isTypedHere(entry("draft", "stored", null))).toBe(false);
    expect(isTypedHere(entry(null, "sample", null))).toBe(false);
  });

  it("says an order entered here is not in the order flow, and keeps Not started for a sample", () => {
    expect(stageWordKey({ source: "stored" })).toBe("cells.notInFlow");
    expect(stageWordKey({ source: "sample" })).toBe("cells.notStarted");
  });
});

describe("who holds an order the tracker does not know (prompt 020)", () => {
  const stored = (patch: Partial<SalesOrderRow> = {}) =>
    order("SO-20261213-0003", {
      source: "stored",
      captureState: "submitted",
      workflowStatus: "Fields confirmed",
      workflowOwnerRole: "PRODUCT_MANAGER",
      ...patch,
    });
  const join = (orders: SalesOrderRow[], tracker: TrackerOrder[] = []) =>
    joinOrders({ orders, tracker, toConfirm: new Set(), flow: FLOW });

  it("takes the team from area 2's workflow when the tracker has no row", () => {
    const [row] = join([stored()]);
    expect(row?.ownerRole).toBe("PRODUCT_MANAGER");
    expect(row?.status).toBeNull();
  });

  it("keeps the tracker's team when the tracker has one", () => {
    const [row] = join(
      [stored()],
      [tracked("SO-20261213-0003", "c", { ownerRole: "APPROVER" })],
    );
    expect(row?.ownerRole).toBe("APPROVER");
  });

  it("counts an order a team holds as open, and a cancelled one, which nobody holds, as finished", () => {
    const [held, cancelled] = join([
      stored(),
      stored({ workflowStatus: "Cancelled", workflowOwnerRole: null }),
    ]);
    expect(held && isOpen(held)).toBe(true);
    expect(cancelled && isOpen(cancelled)).toBe(false);
  });

  it("says that an order entered here is over once it is void, cancelled or closed", () => {
    const isOver = (patch: Partial<SalesOrderRow>) => {
      const [row] = join([stored({ workflowOwnerRole: null, ...patch })]);
      return isOverHere(must(row));
    };
    // Cancelled or closed: it keeps its label, and no team holds it.
    expect(isOver({})).toBe(true);
    expect(isOver({ captureState: "void", workflowStatus: null })).toBe(true);

    expect(isOver({ workflowOwnerRole: "WAREHOUSE" })).toBe(false);
    expect(isOver({ workflowStatus: null })).toBe(false);
    expect(isOver({ captureState: "draft", workflowStatus: null })).toBe(false);
    expect(isOver({ source: "sample", captureState: null })).toBe(false);
  });

  it("names nobody for an order no team holds", () => {
    const [row] = join([
      stored({ workflowStatus: null, workflowOwnerRole: null }),
    ]);
    expect(row?.ownerRole).toBeNull();
  });
});
