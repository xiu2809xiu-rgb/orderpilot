import { DEMO_PERSONAS, type OrderFlow } from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RecordedMove } from "../../src/modules/workflows/domain/recorded-move.js";
import { OrderWorkflowRepository } from "../../src/modules/workflows/order-workflow.repository.js";
import { orderFlowResponseSchema } from "../../src/modules/workflows/workflows.schemas.js";
import { API } from "../support/auth.js";
import {
  enteredOrders,
  type EnteredOrders,
} from "../support/entered-orders.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// The rules stand in finishing-moves.test.ts and running-flow.test.ts. Here
// people move an order on, and its steps are held against what was recorded.
describe("the steps of an order entered here, as its page reads them (#803)", () => {
  let t: TestApp;
  let orders: EnteredOrders;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    orders = await enteredOrders(t);
  });
  afterAll(async () => {
    await t.close();
  });

  const flowOf = async (orderNo: string): Promise<OrderFlow> =>
    orderFlowResponseSchema.parse(
      await orders.get("SUPPORT", `${API}/workflows/orders/${orderNo}/flow`),
    ).data;
  const stepOf = ({ steps }: OrderFlow, key: string) =>
    steps.find((step) => step.key === key);
  /** What was done, when and by whom, without the task that is waited for. */
  const doneOf = ({ timeline }: OrderFlow) =>
    timeline
      .filter(({ kind }) => kind !== "task.created")
      .map(({ at, actor, summary }) => ({ at, who: actor.name, summary }));
  /** When the machine last recorded a move of this kind. */
  const momentOf = async (
    orderNo: string,
    type: RecordedMove["type"],
  ): Promise<string> => {
    const moves = await t.app.get(OrderWorkflowRepository).movesOf(orderNo);
    const move = moves.findLast((one) => one.type === type);
    if (!move) throw new Error(`${orderNo} has no ${type}`);
    return move.at.toISOString();
  };

  it("says of each step when it was done and who did it", async () => {
    const orderNo = await orders.submit("PO-ON-RECORD", "2", {
      prepaymentPercent: "50",
    });
    await orders.checkStock(orderNo, true);
    await orders.doTask("SUPPORT", "SEND_PI", orderNo);
    await orders.pay(orderNo, "12.50");
    await orders.doTask("WAREHOUSE", "PACK_ORDER", orderNo);

    const submitted = await momentOf(orderNo, "ORDER_STARTED");
    const checked = await momentOf(orderNo, "STOCK_CHECKED");
    const sent = await momentOf(orderNo, "PI_SENT");
    const paid = await momentOf(orderNo, "PAYMENT_CONFIRMED");
    const packed = await momentOf(orderNo, "PACKING_STARTED");
    // Five moments, or the lines below could not tell one from another.
    expect(new Set([submitted, checked, sent, paid, packed]).size).toBe(5);

    const flow = await flowOf(orderNo);
    const support = DEMO_PERSONAS.SUPPORT;
    expect(doneOf(flow)).toEqual([
      {
        at: submitted,
        who: support,
        summary: expect.stringContaining("PO-ON-RECORD") as string,
      },
      { at: submitted, who: support, summary: "Step done: Fields confirmed" },
      {
        at: checked,
        who: DEMO_PERSONAS.PRODUCT_MANAGER,
        summary: "Step done: Stock checked",
      },
      {
        at: sent,
        who: support,
        summary: "Step done: Pro forma invoice sent",
      },
      { at: paid, who: DEMO_PERSONAS.FINANCE, summary: "Prepayment confirmed" },
      {
        at: packed,
        who: DEMO_PERSONAS.WAREHOUSE,
        summary: "Step done: Packed",
      },
    ]);
    expect(
      flow.steps.map(({ key, state, completedAt }) => [
        key,
        state,
        completedAt,
      ]),
    ).toEqual([
      ["po-received", "done", submitted],
      ["fields-confirmed", "done", submitted],
      ["stock-checked", "done", checked],
      ["spr-approval", "skipped", null],
      ["pi-sent", "done", sent],
      ["payment-confirmed", "done", paid],
      ["packed", "done", packed],
      ["invoiced", "current", null],
      ["shipping-documents", "upcoming", null],
    ]);
  });

  it("opens a step again that was taken back, and dates one that is done again by its last time", async () => {
    const orderNo = await orders.submit("PO-TAKEN-BACK", "2");
    await orders.checkStock(orderNo, true);
    const task = await orders.doTask("SUPPORT", "SEND_PI", orderNo);
    const first = await momentOf(orderNo, "PI_SENT");
    const line = "Step done: Pro forma invoice sent";
    const sentLines = (flow: OrderFlow) =>
      doneOf(flow).filter(({ summary }) => summary === line);
    expect(sentLines(await flowOf(orderNo))).toHaveLength(1);

    await orders.undoTask("SUPPORT", task);
    const open = await flowOf(orderNo);
    expect(stepOf(open, "pi-sent")).toMatchObject({
      state: "current",
      completedAt: null,
    });
    expect(sentLines(open)).toEqual([]);

    await orders.doTask("SUPPORT", "SEND_PI", orderNo);
    const last = await momentOf(orderNo, "PI_SENT");
    expect(last).not.toBe(first);
    const again = await flowOf(orderNo);
    expect(stepOf(again, "pi-sent")).toMatchObject({
      state: "done",
      completedAt: last,
    });
    expect(sentLines(again)).toEqual([
      { at: last, who: DEMO_PERSONAS.SUPPORT, summary: line },
    ]);
  });

  it("waits for the payment on credit terms after the goods are packed, until somebody pays", async () => {
    const orderNo = await orders.submit("PO-ON-CREDIT", "2");
    await orders.checkStock(orderNo, true);
    await orders.doTask("SUPPORT", "SEND_PI", orderNo);
    await orders.doTask("WAREHOUSE", "PACK_ORDER", orderNo);
    const packed = await flowOf(orderNo);
    expect(stepOf(packed, "packed")?.state).toBe("done");
    expect(stepOf(packed, "payment-confirmed")).toMatchObject({
      state: "upcoming",
      completedAt: null,
    });

    await orders.pay(orderNo, "25.00");
    const paid = await flowOf(orderNo);
    const [confirmation] = paid.payment.confirmations;
    expect(stepOf(paid, "payment-confirmed")).toMatchObject({
      state: "done",
      completedAt: confirmation?.confirmedAt,
    });
  });
});
