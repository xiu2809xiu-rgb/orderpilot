import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import type { PaymentRecord } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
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
    const flow = runningFlowOf(sample, view, [paid], null);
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
    const flow = runningFlowOf(sample, view, [], null);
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
