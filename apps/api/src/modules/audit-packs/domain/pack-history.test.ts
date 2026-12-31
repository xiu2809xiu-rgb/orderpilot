import type { OrderFlow } from "@orderpilot/shared";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { beforeAll, describe, expect, it } from "vitest";
import { flowsOf } from "../testing/pack-kit.contract.js";
import { historyOf } from "./pack-history.js";

const dataset = createSyntheticDataset();
let paidFlow: OrderFlow;

beforeAll(async () => {
  const [paid] = dataset.payments;
  if (!paid) throw new Error("The set has a payment");
  const flow = await flowsOf(dataset)(paid.orderNo);
  if (flow === null) throw new Error(`${paid.orderNo} has a workflow`);
  paidFlow = flow;
});

const said = (flow: OrderFlow) =>
  historyOf(flow).map(({ what, by }) => `${what} | ${by ?? ""}`);
const at = "2026-10-05T02:00:00.000Z";
const step = (summary: string, id = "1"): OrderFlow["timeline"][number] => ({
  id: `018f0000-0000-7000-8000-00000000000${id}`,
  at,
  kind: "step.completed",
  actor: { kind: "user", name: "Mei Tan" },
  summary,
});

describe("an order's history in the index", () => {
  it("has every step that was done, who did it, and each payment once with its figures", () => {
    const steps = paidFlow.timeline.filter(
      ({ kind }) => kind === "step.completed",
    );
    const [payment] = paidFlow.payment.confirmations;
    if (!payment) throw new Error("It is paid");
    const history = said(paidFlow);
    expect(history[0]).toMatch(/^PO \S+ received for \S+ \| OrderPilot$/);
    expect(history).toContain("Fields confirmed | Mei Tan");
    expect(
      history.filter((line) => line.includes("confirmed: USD")),
    ).toHaveLength(paidFlow.payment.confirmations.length);
    expect(history.join("\n")).toContain(
      `reference ${payment.reference.value ?? ""}`,
    );
    expect(history.join("\n")).not.toContain("Step done");
    // The step says that it was confirmed, and the payment says it better.
    expect(history.some((line) => line.startsWith("Payment confirmed |"))).toBe(
      false,
    );
    expect(history.length).toBeGreaterThanOrEqual(steps.length);
  });

  it("goes from the oldest to the newest", () => {
    const times = historyOf(paidFlow).map((event) => event.at.getTime());
    expect(times).toEqual(times.toSorted((a, b) => a - b));
    expect(new Set(times).size).toBeGreaterThan(3);
  });

  it("says neither the figure nor the reference of a payment to a role that sees no price", async () => {
    const { payment, order } = paidFlow;
    const hidden = await flowsOf(dataset, "WAREHOUSE")(order.no);
    if (hidden === null) throw new Error("It has a workflow");
    const history = said(hidden).join("\n");
    expect(history).toContain("confirmed: Amount hidden, paid on ");
    expect(history).toContain("reference hidden");
    for (const { reference } of payment.confirmations) {
      expect(history).not.toContain(reference.value);
    }
    expect(history).not.toContain("USD");
  });

  it("leaves out what is not done and what was only a reminder", () => {
    const flow: OrderFlow = {
      ...paidFlow,
      timeline: [
        { ...step("Send the PI", "1"), kind: "task.created" },
        { ...step("Reminder sent to Mei Tan", "2"), kind: "reminder.sent" },
        step("Step done: Packed", "3"),
      ],
      payment: { ...paidFlow.payment, confirmations: [] },
    };
    expect(said(flow)).toEqual(["Packed | Mei Tan"]);
  });

  it("names the proforma invoice that was sent, and why one was reversed", () => {
    const flow: OrderFlow = {
      ...paidFlow,
      timeline: [step("Step done: Pro forma invoice sent")],
      payment: { ...paidFlow.payment, confirmations: [] },
      pi: {
        recordNo: "PI-20261005-0001",
        issue: 2,
        sentAt: "2026-10-06T02:00:00.000Z",
        sentBy: "Mei Tan",
        reversals: [
          {
            issue: 1,
            reason: "Wrong quantity on line 2",
            at: "2026-10-05T08:00:00.000Z",
            by: "Daryl Foo",
          },
        ],
        reissuable: false,
      },
    };
    expect(said(flow)).toEqual([
      "Proforma invoice PI-20261005-0001, issue 1, reversed: Wrong quantity on line 2 | Daryl Foo",
      "Proforma invoice PI-20261005-0001 sent, issue 2 | Mei Tan",
    ]);
  });

  it("says why an order was cancelled", () => {
    const flow: OrderFlow = {
      ...paidFlow,
      timeline: [step("Step done: Fields confirmed")],
      payment: { ...paidFlow.payment, confirmations: [] },
      cancelled: {
        reason: "The customer bought elsewhere",
        at: "2026-10-07T02:00:00.000Z",
      },
    };
    expect(said(flow)).toEqual([
      "Fields confirmed | Mei Tan",
      "Order cancelled: The customer bought elsewhere | ",
    ]);
  });

  it("keeps a step whose words it does not know", () => {
    const flow: OrderFlow = {
      ...paidFlow,
      timeline: [step("The PI was sent by post")],
      payment: { ...paidFlow.payment, confirmations: [] },
    };
    expect(said(flow)).toEqual(["The PI was sent by post | Mei Tan"]);
  });
});
