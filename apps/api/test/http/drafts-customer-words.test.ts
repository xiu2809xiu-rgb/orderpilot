import { draftResponseSchema } from "@orderpilot/shared";
import {
  SAMPLE_SCREEN_STATES,
  syntheticDataset,
} from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SAMPLE_STEPS } from "../../src/modules/checks/domain/mock-status.js";
import { WorkflowOrderStatusReader } from "../../src/modules/workflows/workflow-order-status-reader.js";
import { API, call, demoSignIn, type Browser } from "../support/auth.js";
import {
  enteredOrders,
  type EnteredOrders,
} from "../support/entered-orders.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const { orders: samples, payments } = syntheticDataset();
const NOT_CONFIRMED = "The ship date is not confirmed yet.";

describe("where an order stands, in an update the AI drafts for its customer (#710)", () => {
  let t: TestApp;
  let support: Browser;
  let orders: EnteredOrders;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    orders = await enteredOrders(t);
    support = await demoSignIn(t, "SUPPORT");
  }, 180_000);
  afterAll(async () => {
    await t.close();
  });

  /** The draft in its parts: what it says of the order, and the text around that. */
  const updateOf = async (orderNo: string) => {
    const res = await call(t, support, "post", `${API}/drafts`, {
      csrf: true,
      body: {
        kind: "CUSTOMER_ORDER_UPDATE",
        subjectType: "ORDER",
        subjectNo: orderNo,
        mode: "ai",
      },
    });
    expect(res.status, res.text).toBe(201);
    const { subject, body } = draftResponseSchema.parse(res.body).data;
    const [head = "", items = ""] = body.split("\n\nItems on the order:");
    expect(items).not.toBe("");
    return { subject, head, told: head.split("\n\n").at(-1) };
  };

  it.each(SAMPLE_SCREEN_STATES)(
    "uses none of our own words and no bare date for a sample at %s",
    async (state) => {
      const labels = SAMPLE_STEPS.map(({ status }) => status.label);
      const workflow = t.app.get(WorkflowOrderStatusReader, { strict: false });
      const here = samples.filter((one) => one.sampleScreenState === state);
      expect(here.length).toBeGreaterThan(0);
      for (const { header } of here) {
        const { subject, head, told } = await updateOf(header.no);
        const text = `${subject}\n${head}`;
        expect(told, header.no).toMatch(/^Your order |^We (are|have) /);
        // The workflow runs some of the samples and has labels of its own.
        const run = await workflow.statusOf(header.no);
        const itsLabel = run ? [run.status.label] : [];
        for (const ours of [...labels, ...itsLabel, "SPR", "AWB"]) {
          expect(text, `${header.no}: ${ours}`).not.toContain(ours);
        }
        expect(text, header.no).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      }
    },
    60_000,
  );

  it("follows a sample that a person has moved on", async () => {
    const due = payments.find(
      ({ paymentType, status }) =>
        paymentType === "prepayment" && status === "expected",
    );
    if (!due) throw new Error("no sample waits for its prepayment");
    expect((await updateOf(due.orderNo)).told).toMatch(
      /^We have sent you the proforma invoice, and we are waiting for your payment\. /,
    );
    await orders.pay(due.orderNo, due.amount);
    expect((await updateOf(due.orderNo)).told).toMatch(
      /^We have received your payment, and your order is with our warehouse\. /,
    );
  });

  it("follows an order entered here from step to step", async () => {
    const orderNo = await orders.submit("PO-WORDS-1", "2", {
      shipmentDate: "2099-01-08",
    });
    const ships = "The expected ship date is 8 Jan 2099.";
    const says = async (status: string) => {
      expect((await updateOf(orderNo)).told).toBe(`${status} ${ships}`);
    };
    await says("We are checking our stock for your order.");
    await orders.checkStock(orderNo, true);
    await says("We are preparing the proforma invoice for your order.");
    await orders.doTask("SUPPORT", "SEND_PI", orderNo);
    // Nothing is due before it ships, so the update asks for no payment.
    await says("Your order is with our warehouse.");
    await orders.doTask("WAREHOUSE", "PACK_ORDER", orderNo);
    await says("Your order is packed.");
  });

  it("asks for a payment only while one is due, and names no ship date that has passed", async () => {
    const orderNo = await orders.submit("PO-WORDS-2", "2", {
      prepaymentPercent: "100",
      shipmentDate: "2026-11-20",
    });
    await orders.checkStock(orderNo, true);
    await orders.doTask("SUPPORT", "SEND_PI", orderNo);
    expect((await updateOf(orderNo)).told).toBe(
      `We have sent you the proforma invoice, and we are waiting for your payment. ${NOT_CONFIRMED}`,
    );
    await orders.pay(orderNo, "25.00");
    expect((await updateOf(orderNo)).told).toBe(
      `We have received your payment, and your order is with our warehouse. ${NOT_CONFIRMED}`,
    );
  });

  it("says that an order on hold is being handled, without our reason and without its date", async () => {
    const orderNo = await orders.submit("PO-WORDS-3", "2", {
      shipmentDate: "2099-01-08",
    });
    await orders.checkStock(orderNo, false);
    const { head, told } = await updateOf(orderNo);
    expect(told).toBe(`Your order is being handled. ${NOT_CONFIRMED}`);
    expect(head).not.toMatch(/hold|stock/i);
    await orders.cancel(orderNo);
    expect((await updateOf(orderNo)).told).toBe("Your order is cancelled.");
  });
});
