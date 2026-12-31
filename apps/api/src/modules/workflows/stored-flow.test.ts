import { unmaskedOrderFlowSchema } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { facts } from "../orders/domain/test-facts.js";
import type { RecordedMove } from "./domain/recorded-move.js";
import type { OrderStatusView } from "./order-workflow.service.js";
import { runningFlowOf } from "./running-flow.js";
import { storedFlowOf } from "./stored-flow.js";

const STARTED = new Date("2026-12-13T02:30:00.000Z");
const submitted = facts({
  orderNo: "SO-20261213-0007",
  captureState: "submitted",
  externalDocumentNo: "PO-TYPED-1",
  prepaymentPercent: "30.00",
  total: "1200.00",
});

function view(patch: Partial<OrderStatusView> = {}): OrderStatusView {
  return {
    orderRef: submitted.orderNo,
    status: "Confirmed",
    navisionStatus: null,
    holds: [],
    resumeTo: null,
    currentStep: "stock-checked",
    ownerRole: "PRODUCT_MANAGER",
    since: STARTED,
    open: true,
    ...patch,
  };
}

const stateOf = (flow: { steps: { key: string; state: string }[] }) =>
  Object.fromEntries(flow.steps.map((step) => [step.key, step.state]));

describe("a stored order's flow from its facts", () => {
  const flow = storedFlowOf(submitted, "Synthetic Customer", STARTED);

  it("is a flow the route can send", () => {
    expect(unmaskedOrderFlowSchema.safeParse(flow).success).toBe(true);
  });

  it("carries the order's own facts and the customer's name", () => {
    expect(flow.order).toEqual({
      no: "SO-20261213-0007",
      sellToCustomerNo: "C-0001",
      customerName: "Synthetic Customer",
      externalDocumentNo: "PO-TYPED-1",
      orderDate: "2026-11-08",
    });
    expect(flow.payment).toEqual({
      prepaymentPercent: "30.00",
      amountDue: null,
      confirmations: [],
    });
    expect(flow.documents).toEqual([]);
  });

  it("has the PO and its fields done at the submit, and skips SPR approval", () => {
    expect(stateOf(flow)).toEqual({
      "po-received": "done",
      "fields-confirmed": "done",
      "stock-checked": "upcoming",
      "spr-approval": "skipped",
      "pi-sent": "upcoming",
      "payment-confirmed": "upcoming",
      packed: "upcoming",
      invoiced: "upcoming",
      "shipping-documents": "upcoming",
    });
    const done = flow.steps.filter((step) => step.state === "done");
    expect(done.map((step) => step.completedAt)).toEqual([
      STARTED.toISOString(),
      STARTED.toISOString(),
    ]);
  });

  it("says the order was entered, and names no figure", () => {
    expect(flow.timeline.map((event) => event.summary)).toEqual([
      "PO PO-TYPED-1 entered for SO-20261213-0007",
      "Step done: Fields confirmed",
    ]);
    expect(JSON.stringify(flow.timeline)).not.toContain("1200");
  });
});

describe("a stored order's flow once the machine's view is laid over it", () => {
  const base = storedFlowOf(submitted, "Synthetic Customer", STARTED);
  const start: RecordedMove = {
    type: "ORDER_STARTED",
    at: STARTED,
    person: "Mei Tan",
    reason: null,
    data: { fields: "order-form" },
  };

  it("waits on the product manager's stock check right after the submit", () => {
    const flow = runningFlowOf(base, view(), [start], [], null);
    const current = flow.steps.find((step) => step.state === "current");
    expect(current).toMatchObject({
      key: "stock-checked",
      ownerRole: "PRODUCT_MANAGER",
    });
    expect(unmaskedOrderFlowSchema.safeParse(flow).success).toBe(true);
  });

  it("begins with what the person did who submitted it (#803)", () => {
    const linesOf = (moves: RecordedMove[]) =>
      runningFlowOf(base, view(), moves, [], null).timeline.map(
        ({ actor, summary }) => [actor.kind, actor.name, summary],
      );
    const task = [
      "system",
      "OrderPilot",
      "Task for Product manager: Stock checked",
    ];
    expect(linesOf([start])).toEqual([
      ["user", "Mei Tan", "PO PO-TYPED-1 entered for SO-20261213-0007"],
      ["user", "Mei Tan", "Step done: Fields confirmed"],
      task,
    ]);
    // One that the system started for nobody is the system's.
    expect(linesOf([{ ...start, person: null }])).toEqual([
      ["system", "OrderPilot", "PO PO-TYPED-1 entered for SO-20261213-0007"],
      ["system", "OrderPilot", "Step done: Fields confirmed"],
      task,
    ]);
  });

  it("keeps the submit's time on the first steps after a later move", () => {
    const later = new Date("2026-12-14T05:00:00.000Z");
    const flow = runningFlowOf(
      base,
      view({
        status: "StockChecked",
        currentStep: "pi-sent",
        ownerRole: "SUPPORT",
        since: new Date("2026-12-15T05:00:00.000Z"),
      }),
      [
        start,
        {
          type: "STOCK_CHECKED",
          at: later,
          person: "Priya Nair",
          reason: null,
          data: { stockCoversOrder: "true" },
        },
      ],
      [],
      "360.00",
    );
    const at = Object.fromEntries(
      flow.steps.map((step) => [step.key, step.completedAt]),
    );
    expect(at["po-received"]).toBe(STARTED.toISOString());
    expect(at["fields-confirmed"]).toBe(STARTED.toISOString());
    expect(at["stock-checked"]).toBe(later.toISOString());
    // Passed without an SPR, the optional step reads as skipped, not done.
    expect(stateOf(flow)["spr-approval"]).toBe("skipped");
    const ids = flow.timeline.map((event) => event.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
