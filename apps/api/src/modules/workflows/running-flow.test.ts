import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import {
  unmaskedOrderFlowSchema,
  type PaymentRecord,
  type UnmaskedOrderFlow,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { RecordedMove } from "./domain/recorded-move.js";
import { MockWorkflowReadModel } from "./mock-workflow-read-model.js";
import type { OrderStatusView } from "./order-workflow.service.js";
import { runningFlowOf } from "./running-flow.js";

const dataset = createSyntheticDataset();
const model = new MockWorkflowReadModel(() => dataset);

describe("a running order's timeline (#275)", () => {
  it("says a payment was confirmed without saying how much", async () => {
    const orderNo = dataset.orders[0]?.header.no ?? "none";
    const sample = await model.flowOf(orderNo);
    if (!sample) throw new Error(`no flow for ${orderNo}`);
    const paid: PaymentRecord = {
      id: "7c1b3f0e-3b7a-4d62-9a3e-0d2f6a1b9c12",
      orderNo,
      paymentType: "prepayment",
      amount: "98765.43",
      currencyCode: "USD",
      reference: "SYN-REF-777",
      paidOn: "2026-11-02",
      confirmedAt: "2026-11-02T03:00:00.000Z",
      confirmedBy: "Finance demo",
    };
    const view: OrderStatusView = {
      orderRef: orderNo,
      status: "AwaitingPayment",
      navisionStatus: null,
      holds: [],
      resumeTo: null,
      currentStep: null,
      ownerRole: null,
      since: new Date("2026-11-03T00:00:00.000Z"),
      open: true,
    };
    const flow = runningFlowOf(sample, view, [], [paid], null);
    const line = flow.timeline.find((event) => event.id === paid.id);
    expect(line?.summary).toBe("Prepayment confirmed");
    expect(JSON.stringify(flow.timeline)).not.toMatch(/98,?765/);
  });

  it("does the same on a sample flow's own timeline", async () => {
    const withPayment = dataset.payments.find(
      (payment) => payment.status === "confirmed",
    );
    if (!withPayment) throw new Error("no confirmed payment");
    const flow = await model.flowOf(withPayment.orderNo);
    const lines = (flow?.timeline ?? []).filter(
      (event) => event.kind === "payment.confirmed",
    );
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.summary).not.toMatch(/\d/);
    }
  });
});

describe("a cancelled order's steps (#251, point 5)", () => {
  it("keeps the steps before where it stopped as done, skips the rest and says why", async () => {
    const orderNo = dataset.orders[0]?.header.no ?? "none";
    const sample = await model.flowOf(orderNo);
    if (!sample) throw new Error(`no flow for ${orderNo}`);
    const view: OrderStatusView = {
      orderRef: orderNo,
      status: "Cancelled",
      navisionStatus: null,
      holds: [],
      resumeTo: null,
      currentStep: null,
      ownerRole: null,
      since: new Date("2026-12-15T02:00:00.000Z"),
      open: false,
      cancelled: {
        atStep: "stock-checked",
        reason: "The customer will not revise the PO",
      },
    };
    const flow = runningFlowOf(sample, view, [], [], null);
    const stop = flow.steps.findIndex((step) => step.key === "stock-checked");
    expect(stop).toBeGreaterThan(0);
    expect(
      flow.steps.slice(stop).every((step) => step.state === "skipped"),
    ).toBe(true);
    expect(
      flow.steps.slice(0, stop).every((step) => step.state !== "skipped"),
    ).toBe(true);
    expect(flow.steps.some((step) => step.state === "current")).toBe(false);
    expect(flow.cancelled).toEqual({
      reason: "The customer will not revise the PO",
      at: "2026-12-15T02:00:00.000Z",
    });
    expect(flow.timeline.some((event) => event.kind === "task.created")).toBe(
      false,
    );
  });
});

describe("the steps an order has finished since the machine runs it (#803)", () => {
  const minute = (n: number) =>
    new Date(Date.parse("2026-12-31T02:00:00.000Z") + n * 60_000);
  const move = (
    type: RecordedMove["type"],
    at: number,
    person: string | null,
  ): RecordedMove => ({ type, at: minute(at), person, reason: null, data: {} });
  const viewAt = (
    currentStep: string | null,
    patch: Partial<OrderStatusView> = {},
  ): OrderStatusView => ({
    orderRef: "SO-0001",
    status: "Packing",
    navisionStatus: null,
    holds: [],
    resumeTo: null,
    currentStep,
    ownerRole: null,
    // Long after every move, as after a hold.
    since: minute(500),
    open: true,
    ...patch,
  });
  /** A sample that has to send its PI: its stock was checked in its own story. */
  const sampleOf = async (prepaymentPercent: string) => {
    const order = dataset.orders.find(
      ({ sampleScreenState, header, stockShortfall }) =>
        sampleScreenState === "sample-pi-to-send" &&
        stockShortfall === null &&
        Number(header.prepaymentPercent) === Number(prepaymentPercent),
    );
    const flow = await model.flowOf(order?.header.no ?? "");
    if (!flow) throw new Error(`no sample with ${prepaymentPercent}%`);
    return flow;
  };
  const stepOf = (flow: UnmaskedOrderFlow, key: string) => {
    const found = flow.steps.find((step) => step.key === key);
    if (!found) throw new Error(`no step ${key}`);
    return found;
  };
  /** The lines of the timeline that the sample's own story does not have. */
  const newLines = (flow: UnmaskedOrderFlow, sample: UnmaskedOrderFlow) => {
    const own = new Set(sample.timeline.map((event) => event.id));
    return flow.timeline
      .filter((event) => !own.has(event.id))
      .map(({ at, actor, summary }) => [at, actor.kind, actor.name, summary]);
  };
  const SENT = move("PI_SENT", 10, "Mei Tan");
  const PACKED = move("PACKING_STARTED", 200, "Hafiz Rahman");

  it("carry each the moment and the person of its own move, on the step and in the timeline", async () => {
    const sample = await sampleOf("0");
    const flow = runningFlowOf(
      sample,
      viewAt("invoiced", { ownerRole: "SUPPORT" }),
      [SENT, PACKED],
      [],
      null,
    );
    expect(stepOf(flow, "pi-sent")).toMatchObject({
      state: "done",
      completedAt: minute(10).toISOString(),
    });
    expect(stepOf(flow, "packed")).toMatchObject({
      state: "done",
      completedAt: minute(200).toISOString(),
    });
    expect(newLines(flow, sample)).toEqual([
      [
        minute(10).toISOString(),
        "user",
        "Mei Tan",
        "Step done: Pro forma invoice sent",
      ],
      [minute(200).toISOString(), "user", "Hafiz Rahman", "Step done: Packed"],
      // What is waited for came with the last change, and nobody made it.
      [
        minute(500).toISOString(),
        "system",
        "OrderPilot",
        "Task for Support: Invoiced",
      ],
    ]);
    expect(unmaskedOrderFlowSchema.safeParse(flow).success).toBe(true);
  });

  it("leave the sample's own story as it was", async () => {
    const sample = await sampleOf("0");
    const flow = runningFlowOf(
      sample,
      viewAt("invoiced"),
      [SENT, PACKED],
      [],
      null,
    );
    const checked = stepOf(sample, "stock-checked");
    expect(checked.state).toBe("done");
    expect(stepOf(flow, "stock-checked")).toEqual(checked);
    const told = sample.timeline.filter(
      ({ kind }) => kind !== "task.created" && kind !== "reminder.sent",
    );
    expect(told.length).toBeGreaterThan(1);
    expect(flow.timeline).toEqual(expect.arrayContaining(told));
  });

  it("are no longer late once they are done, and the reminder goes with the task", async () => {
    const waiting = await Promise.all(
      dataset.orders
        .filter(
          ({ sampleScreenState }) =>
            sampleScreenState === "sample-awaiting-payment",
        )
        .map(({ header }) => model.flowOf(header.no)),
    );
    const sample = waiting.find((flow) =>
      flow?.timeline.some(({ kind }) => kind === "reminder.sent"),
    );
    if (!sample) throw new Error("no payment that somebody was reminded of");
    expect(stepOf(sample, "payment-confirmed").overdue).toBe(true);
    const flow = runningFlowOf(
      sample,
      viewAt("packed"),
      [move("PAYMENT_CONFIRMED", 10, "Grace Ong")],
      [],
      null,
    );
    expect(stepOf(flow, "payment-confirmed")).toMatchObject({
      state: "done",
      overdue: false,
    });
    expect(flow.timeline.some(({ kind }) => kind === "reminder.sent")).toBe(
      false,
    );
  });

  it("say OrderPilot for a move that the system made alone", async () => {
    const sample = await sampleOf("0");
    const flow = runningFlowOf(
      sample,
      viewAt("invoiced"),
      [SENT, move("PACKING_STARTED", 200, null)],
      [],
      null,
    );
    expect(
      flow.timeline.find(({ summary }) => summary === "Step done: Packed")
        ?.actor,
    ).toEqual({ kind: "system", name: "OrderPilot" });
  });

  it("show the last move of a step that was taken back and done again, and none while it is open", async () => {
    const sample = await sampleOf("0");
    const back = move("PI_SEND_UNDONE", 20, "Mei Tan");
    const open = runningFlowOf(
      sample,
      viewAt("pi-sent", { status: "StockChecked" }),
      [SENT, back],
      [],
      null,
    );
    expect(stepOf(open, "pi-sent")).toMatchObject({
      state: "current",
      completedAt: null,
    });
    expect(
      open.timeline.filter(({ summary }) =>
        summary.startsWith("Step done: Pro"),
      ),
    ).toEqual([]);

    const again = runningFlowOf(
      sample,
      viewAt("packed", { status: "AwaitingPayment" }),
      [SENT, back, move("PI_SENT", 30, "Siti Aminah")],
      [],
      null,
    );
    expect(stepOf(again, "pi-sent").completedAt).toBe(minute(30).toISOString());
    expect(
      again.timeline
        .filter(({ summary }) => summary.startsWith("Step done: Pro"))
        .map(({ at, actor }) => [at, actor.name]),
    ).toEqual([[minute(30).toISOString(), "Siti Aminah"]]);
  });

  it("have one line for a step that the sample had finished and that was done again since, and none in between", async () => {
    const sample = await sampleOf("0");
    const checks = (flow: UnmaskedOrderFlow) =>
      flow.timeline
        .filter(({ summary }) => summary === "Step done: Stock checked")
        .map(({ at, actor }) => [at, actor.name]);
    expect(checks(sample)).toHaveLength(1);
    const undone = move("STOCK_CHECK_UNDONE", 1, "Priya Nair");
    const open = runningFlowOf(
      sample,
      viewAt("stock-checked", { status: "Confirmed" }),
      [undone],
      [],
      null,
    );
    expect(checks(open)).toEqual([]);

    const again = runningFlowOf(
      sample,
      viewAt("pi-sent", { status: "StockChecked" }),
      [undone, move("STOCK_CHECKED", 2, "Siti Aminah")],
      [],
      null,
    );
    expect(stepOf(again, "stock-checked").completedAt).toBe(
      minute(2).toISOString(),
    );
    expect(checks(again)).toEqual([[minute(2).toISOString(), "Siti Aminah"]]);
  });

  describe("the payment", () => {
    const paid = (at: number): PaymentRecord => ({
      id: `7c1b3f0e-3b7a-4d62-9a3e-0d2f6a1b9c${String(at)}`,
      orderNo: "SO-0001",
      paymentType: "balance",
      amount: "10.00",
      currencyCode: "USD",
      reference: `SYN-${String(at)}`,
      paidOn: "2026-12-31",
      confirmedAt: minute(at).toISOString(),
      confirmedBy: "Grace Ong",
    });

    it("stands beside what the sample had paid before", async () => {
      const flows = await Promise.all(
        dataset.orders.map(({ header }) => model.flowOf(header.no)),
      );
      const sample = flows.find((flow) => flow?.payment.confirmations.length);
      if (!sample) throw new Error("no sample that has paid");
      const flow = runningFlowOf(
        sample,
        viewAt("invoiced"),
        [],
        [paid(210)],
        null,
      );
      expect(flow.payment.confirmations).toEqual([
        ...sample.payment.confirmations,
        paid(210),
      ]);
    });

    it("is still to come on credit terms, where the goods go first and nobody has paid", async () => {
      const sample = await sampleOf("0");
      const flow = runningFlowOf(
        sample,
        viewAt("invoiced"),
        [SENT, PACKED],
        [],
        null,
      );
      expect(stepOf(flow, "payment-confirmed")).toMatchObject({
        state: "upcoming",
        completedAt: null,
        overdue: false,
      });
    });

    it("is done on credit terms once the money is in, at the last payment", async () => {
      const sample = await sampleOf("0");
      const flow = runningFlowOf(
        sample,
        viewAt("invoiced"),
        [SENT, PACKED],
        [paid(210), paid(220)],
        null,
      );
      expect(stepOf(flow, "payment-confirmed")).toMatchObject({
        state: "done",
        completedAt: minute(220).toISOString(),
      });
    });

    it("is done by the move that opened the gate, with the payment's own line and no second one", async () => {
      const sample = await sampleOf("30");
      const gate = { ...paid(100), paymentType: "prepayment" as const };
      const flow = runningFlowOf(
        sample,
        viewAt("invoiced"),
        [SENT, move("PAYMENT_CONFIRMED", 100, "Grace Ong"), PACKED],
        // One more came in later, which is not what let the goods go.
        [gate, paid(210)],
        "10.00",
      );
      expect(stepOf(flow, "payment-confirmed")).toMatchObject({
        state: "done",
        completedAt: minute(100).toISOString(),
      });
      expect(newLines(flow, sample).map(([, , , summary]) => summary)).toEqual([
        "Step done: Pro forma invoice sent",
        "Prepayment confirmed",
        "Step done: Packed",
        "Balance confirmed",
        "Task for Support: Invoiced",
      ]);
    });

    it("was not done on an order that was cancelled before anybody paid", async () => {
      const sample = await sampleOf("0");
      const flow = runningFlowOf(
        sample,
        viewAt(null, {
          status: "Cancelled",
          open: false,
          cancelled: { atStep: "packed", reason: "No longer needed" },
        }),
        [SENT, move("CANCELLED", 500, "Mei Tan")],
        [],
        null,
      );
      expect(stepOf(flow, "payment-confirmed").state).toBe("skipped");
      // What was done before keeps its own moment, and not that of the cancel.
      expect(stepOf(flow, "pi-sent").completedAt).toBe(
        minute(10).toISOString(),
      );
    });
  });

  it("read the approval as not needed when the order went past it without one", async () => {
    const short = dataset.orders.find(
      ({ sampleScreenState }) => sampleScreenState === "sample-short-stock",
    );
    const sample = await model.flowOf(short?.header.no ?? "");
    if (!sample) throw new Error("no order short of stock");
    expect(stepOf(sample, "spr-approval").state).toBe("current");
    const flow = runningFlowOf(
      sample,
      viewAt("pi-sent", { status: "StockChecked" }),
      [
        move("STOCK_CHECK_UNDONE", 1, "Priya Nair"),
        move("STOCK_CHECKED", 2, "Priya Nair"),
      ],
      [],
      null,
    );
    expect(stepOf(flow, "spr-approval")).toMatchObject({
      state: "skipped",
      completedAt: null,
      overdue: false,
    });
    expect(
      flow.timeline.some(({ summary }) => summary.endsWith("SPR approval")),
    ).toBe(false);
  });

  it("fall back on the last change, by the system, where no move is on record", async () => {
    const waiting = dataset.orders.find(
      ({ sampleScreenState }) => sampleScreenState === "sample-po-received",
    );
    const sample = await model.flowOf(waiting?.header.no ?? "");
    if (!sample) throw new Error("no order just received");
    const flow = runningFlowOf(sample, viewAt("stock-checked"), [], [], null);
    expect(stepOf(flow, "fields-confirmed")).toMatchObject({
      state: "done",
      completedAt: minute(500).toISOString(),
    });
    expect(newLines(flow, sample)).toContainEqual([
      minute(500).toISOString(),
      "system",
      "OrderPilot",
      "Step done: Fields confirmed",
    ]);
  });
});
