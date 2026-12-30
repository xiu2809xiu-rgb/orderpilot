import {
  parseRecordNumber,
  recordDay,
  ROLES,
  salesOrderResponseSchema,
  type Role,
  type WorkflowTask,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Database } from "../../src/database/database.js";
import { Prisma } from "../../src/generated/prisma/client.js";
import { OrderWorkflowService } from "../../src/modules/workflows/order-workflow.service.js";
import { PiRecordRepository } from "../../src/modules/workflows/pi-record.repository.js";
import { WorkflowTaskRepository } from "../../src/modules/workflows/workflow-task.repository.js";
import {
  orderFlowResponseSchema,
  paymentResponseSchema,
  piReissueResponseSchema,
} from "../../src/modules/workflows/workflows.schemas.js";
import {
  API,
  auditCount,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const W = `${API}/workflows`;
const DATA = syntheticDataset();

/** The orders whose PI Support has still to send, with no prepayment due and enough stock. */
const TO_SEND = DATA.orders.flatMap((order) => {
  const task = DATA.tasks.find(
    (entry) => entry.kind === "SEND_PI" && entry.orderNo === order.header.no,
  );
  return order.sampleScreenState === "sample-pi-to-send" &&
    order.stockShortfall === null &&
    Number(order.header.prepaymentPercent) === 0 &&
    task
    ? [{ orderNo: order.header.no, taskId: task.id }]
    : [];
});

describe("the PI thread (#251, point 6): sent, taken back, reversed and reissued", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  let next = 0;

  const as = (role: Role): Browser => {
    const browser = sessions.get(role);
    if (!browser) throw new Error(`No session for ${role}`);
    return browser;
  };
  /**
   * An order whose PI waits to be sent, put back to where the seed left it, so
   * each test starts clean though only a few sample orders qualify.
   */
  const toSend = async () => {
    const entry = TO_SEND[next % TO_SEND.length];
    next += 1;
    if (!entry) throw new Error("The dataset has no PI to send");
    const database = t.app.get(Database);
    const where = { instance: { orderRef: entry.orderNo } };
    await database.client.workflowInstance.updateMany({
      where: { orderRef: entry.orderNo },
      data: { status: "StockChecked", currentStep: "pi-sent" },
    });
    await database.client.workflowRecord.updateMany({
      where: { recordType: "PI", ...where },
      data: { data: Prisma.DbNull },
    });
    await database.client.paymentConfirmation.deleteMany({
      where: { orderRef: entry.orderNo },
    });
    await database.client.workflowTask.updateMany({
      where: { kind: "SEND_PI", ...where },
      data: { status: "OPEN", completedAt: null },
    });
    await database.client.workflowTask.updateMany({
      where: { kind: { in: ["PACK_ORDER", "CONFIRM_PAYMENT"] }, ...where },
      data: { status: "DONE" },
    });
    return entry;
  };
  const tasksOf = async (role: Role): Promise<WorkflowTask[]> => {
    const res = await call(t, as(role), "get", `${W}/tasks?pageSize=200`);
    expect(res.status).toBe(200);
    return (res.body as { data: WorkflowTask[] }).data;
  };
  const taskFor = async (role: Role, orderNo: string, kind: string) =>
    (await tasksOf(role)).find(
      (task) => task.orderNo === orderNo && task.kind === kind,
    );
  const act = (role: Role, taskId: string, action: "complete" | "undo") =>
    call(t, as(role), "post", `${W}/tasks/${taskId}/${action}`, {
      csrf: true,
    });
  const reissue = (orderNo: string, reason: string, role: Role = "SUPPORT") =>
    call(t, as(role), "post", `${W}/orders/${orderNo}/pi/reissue`, {
      csrf: true,
      body: { reason },
    });
  const flowOf = async (orderNo: string) => {
    const res = await call(
      t,
      as("SUPPORT"),
      "get",
      `${W}/orders/${orderNo}/flow`,
    );
    expect(res.status).toBe(200);
    return orderFlowResponseSchema.parse(res.body).data;
  };
  const statusOf = async (orderNo: string) =>
    (await t.app.get(OrderWorkflowService).statusOf(orderNo))?.status;
  const refusals = () => auditCount(t, "workflows.pi.refused");

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));
  });
  afterAll(async () => {
    await t.close();
  });

  it("starts the order at the stock check, with Support's Send the PI and no PI sent", async () => {
    const { orderNo } = await toSend();
    expect(await statusOf(orderNo)).toBe("StockChecked");
    expect(await taskFor("SUPPORT", orderNo, "SEND_PI")).toBeDefined();
    const flow = await flowOf(orderNo);
    expect(flow.pi).toBeNull();
    expect(flow.steps.find((step) => step.state === "current")).toMatchObject({
      key: "pi-sent",
      ownerRole: "SUPPORT",
    });
  });

  it("moves the order on when Support sends the PI, and gives the warehouse its task when no prepayment is due", async () => {
    const { orderNo, taskId } = await toSend();

    expect((await act("SUPPORT", taskId, "complete")).status).toBe(200);

    expect(await statusOf(orderNo)).toBe("AwaitingPayment");
    expect(await taskFor("SUPPORT", orderNo, "SEND_PI")).toBeUndefined();
    expect(await taskFor("WAREHOUSE", orderNo, "PACK_ORDER")).toBeDefined();
    const flow = await flowOf(orderNo);
    expect(flow.pi).toMatchObject({
      issue: 1,
      reversals: [],
      reissuable: true,
    });
    expect(flow.steps.find((step) => step.state === "current")).toMatchObject({
      key: "packed",
      ownerRole: "WAREHOUSE",
    });
  });

  it("takes back a send made by mistake, while nothing has followed", async () => {
    const { orderNo, taskId } = await toSend();
    await act("SUPPORT", taskId, "complete");

    expect((await act("SUPPORT", taskId, "undo")).status).toBe(200);

    expect(await statusOf(orderNo)).toBe("StockChecked");
    expect(await taskFor("SUPPORT", orderNo, "SEND_PI")).toBeDefined();
    expect(
      await t.app.get(WorkflowTaskRepository).openOf(orderNo, "PACK_ORDER"),
    ).toBeNull();
    expect((await flowOf(orderNo)).pi).toBeNull();
  });

  it("reverses and reissues a PI that went out, keeping every reason, and audits each", async () => {
    const { orderNo, taskId } = await toSend();
    await act("SUPPORT", taskId, "complete");
    const audited = await auditCount(t, "workflows.pi.reissued");

    const first = await reissue(orderNo, "Wrong shipping terms");
    expect(first.status).toBe(200);
    expect(piReissueResponseSchema.parse(first.body).data.issue).toBe(2);
    expect(
      (await reissue(orderNo, "Customer's PO number missing")).status,
    ).toBe(200);

    const pi = (await flowOf(orderNo)).pi;
    expect(pi).toMatchObject({ issue: 3, reissuable: true });
    expect(pi?.reversals.map((r) => [r.issue, r.reason])).toEqual([
      [1, "Wrong shipping terms"],
      [2, "Customer's PO number missing"],
    ]);
    expect(await auditCount(t, "workflows.pi.reissued")).toBe(audited + 2);
    // The order waits on the same step: a reissue does not move it.
    expect(await statusOf(orderNo)).toBe("AwaitingPayment");
    // Reissued, it was really sent: the mistaken-send undo no longer applies.
    expect((await act("SUPPORT", taskId, "undo")).status).toBe(409);
  });

  // The refusal came from inside the transaction, so it rolled its own audit
  // row back and the attempt left no trace (#402).
  it("refuses to take back a PI that was reissued, and keeps one audit row that names the rule", async () => {
    const { orderNo, taskId } = await toSend();
    await act("SUPPORT", taskId, "complete");
    expect((await reissue(orderNo, "Wrong shipping terms")).status).toBe(200);
    const before = await auditEvents(t);

    const refused = await act("SUPPORT", taskId, "undo");

    expect(refused.status).toBe(409);
    expect(refused.text).toContain("This PI has been reissued");
    const known = new Set(before.map((event) => event.id));
    const added = (await auditEvents(t)).filter(
      (event) => !known.has(event.id),
    );
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({
      action: "workflows.pi.refused",
      entityId: orderNo,
      changes: { reason: "already-reissued", orderNo },
    });
    // The record itself refuses too, for a reissue that lands in between.
    await expect(
      t.app.get(PiRecordRepository).unmarkSent(orderNo),
    ).rejects.toThrow("This PI has been reissued");
    // Nothing moved: the PI is still issue 2, and the warehouse still packs.
    expect(await statusOf(orderNo)).toBe("AwaitingPayment");
    expect((await flowOf(orderNo)).pi?.issue).toBe(2);
    expect(await taskFor("WAREHOUSE", orderNo, "PACK_ORDER")).toBeDefined();
  });

  it("refuses a reissue without a reason, from a role that cannot edit orders, and before the PI is sent", async () => {
    const { orderNo, taskId } = await toSend();
    const refused = await refusals();

    expect((await reissue(orderNo, "Not sent yet")).status).toBe(404);
    expect(await refusals()).toBe(refused + 1);

    await act("SUPPORT", taskId, "complete");
    expect((await reissue(orderNo, "   ")).status).toBe(400);
    expect((await reissue(orderNo, "Wrong terms", "WAREHOUSE")).status).toBe(
      403,
    );
    expect((await flowOf(orderNo)).pi?.issue).toBe(1);
  });

  it("refuses a reissue and an undo once a payment is kept or the goods are packed, and audits it", async () => {
    const { orderNo, taskId } = await toSend();
    await act("SUPPORT", taskId, "complete");
    const paid = await call(
      t,
      as("FINANCE"),
      "post",
      `${W}/orders/${orderNo}/payments`,
      {
        csrf: true,
        body: {
          paymentType: "deposit",
          amount: "100.00",
          currencyCode: "USD",
          reference: `PI-TEST-${orderNo}`,
          paidOn: DATA.asOf,
        },
      },
    );
    expect(paid.status).toBe(200);
    const refused = await refusals();

    expect((await reissue(orderNo, "Wrong terms")).status).toBe(409);
    expect((await act("SUPPORT", taskId, "undo")).status).toBe(409);
    expect(await refusals()).toBe(refused + 2);
    expect((await flowOf(orderNo)).pi).toMatchObject({
      issue: 1,
      reissuable: false,
    });
  });

  // Only the seed gave a PI its number, so an order that a person entered
  // stopped at Support's "Mark PI as sent" for good (#749).
  describe("on an order entered here", () => {
    const send = (role: Role, path: string, body: object = {}) =>
      call(t, as(role), "post", path, { csrf: true, body });
    let po = 0;

    /** Entered and submitted by Support, its stock found: the PI waits to be sent. */
    async function entered(prepaymentPercent: string) {
      const [customer] = DATA.customers;
      const [item] = DATA.items;
      if (!customer || !item) throw new Error("The dataset is empty");
      const made = await send("SUPPORT", `${API}/orders`, {
        customerNo: customer.no,
        externalDocumentNo: `PO-PI-${String((po += 1))}`,
        orderDate: "2026-11-10",
        shipmentDate: null,
        prepaymentPercent,
        lines: [{ itemNo: item.no, quantity: "5", unitPrice: "12.50" }],
      });
      expect(made.status, made.text).toBe(201);
      const { orderNo } = salesOrderResponseSchema.parse(made.body).data;
      const submitted = await send(
        "SUPPORT",
        `${API}/orders/${orderNo}/submit`,
        { version: 1 },
      );
      expect(submitted.status, submitted.text).toBe(200);
      const checked = await send(
        "PRODUCT_MANAGER",
        `${W}/orders/${orderNo}/stock-check`,
        { stockCoversOrder: true },
      );
      expect(checked.status, checked.text).toBe(200);
      const task = await taskFor("SUPPORT", orderNo, "SEND_PI");
      if (!task) throw new Error(`Support has no PI to send for ${orderNo}`);
      return { orderNo, taskId: task.id };
    }
    /** The order's one task of this kind, as stored. */
    const stored = (orderNo: string, kind: string) =>
      t.app.get(Database).client.workflowTask.findFirstOrThrow({
        where: { kind, instance: { orderRef: orderNo } },
        select: { id: true, status: true, completedAt: true },
      });
    /** The PI records of one order, whatever their state. */
    const recordsOf = (orderNo: string) =>
      t.app.get(Database).client.workflowRecord.findMany({
        where: { recordType: "PI", instance: { orderRef: orderNo } },
        select: { recordNo: true, data: true },
      });
    /** How many PI numbers have been taken, over all days. */
    const numbersTaken = async () =>
      (
        await t.app.get(Database).client.recordCounter.aggregate({
          where: { recordType: "PI" },
          _sum: { lastValue: true },
        })
      )._sum.lastValue ?? 0;

    it("goes from Support's PI to Finance's payment and the warehouse's packing", async () => {
      const { orderNo, taskId } = await entered("30");
      expect((await flowOf(orderNo)).pi).toBeNull();

      const sent = await act("SUPPORT", taskId, "complete");

      expect(sent.status, sent.text).toBe(200);
      expect(await statusOf(orderNo)).toBe("AwaitingPayment");
      expect(
        await taskFor("FINANCE", orderNo, "CONFIRM_PAYMENT"),
      ).toBeDefined();
      const paid = await send("FINANCE", `${W}/orders/${orderNo}/payments`, {
        paymentType: "prepayment",
        amount: "18.75",
        currencyCode: "USD",
        reference: `PI-TEST-${orderNo}`,
        paidOn: DATA.asOf,
      });
      expect(paid.status, paid.text).toBe(200);
      expect(await statusOf(orderNo)).toBe("Paid");
      const pack = await taskFor("WAREHOUSE", orderNo, "PACK_ORDER");
      if (!pack) throw new Error(`The warehouse has no task for ${orderNo}`);
      const packed = await act("WAREHOUSE", pack.id, "complete");
      expect(packed.status, packed.text).toBe(200);
      expect(await statusOf(orderNo)).toBe("Packing");
    });

    // Undoing the payment closes the Pack task. Undoing the send then closed it a
    // second time, and moved the time it was finished (#402).
    it("leaves a task closed by an earlier undo the time it was closed", async () => {
      const { orderNo, taskId } = await entered("30");
      await act("SUPPORT", taskId, "complete");
      const paid = await send("FINANCE", `${W}/orders/${orderNo}/payments`, {
        paymentType: "prepayment",
        amount: "18.75",
        currencyCode: "USD",
        reference: `PI-TEST-${orderNo}`,
        paidOn: DATA.asOf,
      });
      const { paymentId } = paymentResponseSchema.parse(paid.body).data;
      const undone = await send(
        "FINANCE",
        `${W}/orders/${orderNo}/payments/${paymentId}/undo`,
      );
      expect(undone.status, undone.text).toBe(200);
      const closed = await stored(orderNo, "PACK_ORDER");
      expect(closed).toMatchObject({
        status: "DONE",
        completedAt: expect.any(Date) as Date,
      });

      const res = await act("SUPPORT", taskId, "undo");

      expect(res.status, res.text).toBe(200);
      expect(await statusOf(orderNo)).toBe("StockChecked");
      expect(await stored(orderNo, "PACK_ORDER")).toEqual(closed);
      // Finance's task was open, so this undo is what closed it.
      expect(await stored(orderNo, "CONFIRM_PAYMENT")).toMatchObject({
        status: "DONE",
        completedAt: expect.any(Date) as Date,
      });
    });

    it("gives the PI the next number of the day when it first goes out", async () => {
      const first = await entered("0");
      const second = await entered("0");
      const taken = await numbersTaken();
      expect(await recordsOf(first.orderNo)).toEqual([]);

      await act("SUPPORT", first.taskId, "complete");
      await act("SUPPORT", second.taskId, "complete");

      const one = (await flowOf(first.orderNo)).pi;
      const two = (await flowOf(second.orderNo)).pi;
      const number = parseRecordNumber(one?.recordNo ?? "");
      expect(number).toMatchObject({
        type: "PI",
        date: recordDay(new Date(one?.sentAt ?? 0)),
      });
      expect(parseRecordNumber(two?.recordNo ?? "")).toEqual({
        ...number,
        sequence: (number?.sequence ?? 0) + 1,
      });
      expect(await numbersTaken()).toBe(taken + 2);
    });

    it("keeps that number when the send is taken back and made again, and through a reissue", async () => {
      const { orderNo, taskId } = await entered("0");
      await act("SUPPORT", taskId, "complete");
      const recordNo = (await flowOf(orderNo)).pi?.recordNo;
      const taken = await numbersTaken();
      expect(recordNo).toBeDefined();

      expect((await act("SUPPORT", taskId, "undo")).status).toBe(200);
      expect((await flowOf(orderNo)).pi).toBeNull();
      expect(await recordsOf(orderNo)).toEqual([{ recordNo, data: null }]);

      expect((await act("SUPPORT", taskId, "complete")).status).toBe(200);
      const again = await reissue(orderNo, "Wrong shipping terms");
      expect(again.status, again.text).toBe(200);
      expect((await flowOf(orderNo)).pi).toMatchObject({ recordNo, issue: 2 });
      expect(await recordsOf(orderNo)).toHaveLength(1);
      expect(await numbersTaken()).toBe(taken);
    });

    it("uses up no number when the send fails", async () => {
      const { orderNo, taskId } = await entered("0");
      const taken = await numbersTaken();
      const tasks = t.app.get(WorkflowTaskRepository);
      const failing = vi
        .spyOn(tasks, "openTask")
        .mockRejectedValueOnce(new Error("the next task could not be opened"));

      const failed = await act("SUPPORT", taskId, "complete");
      failing.mockRestore();

      expect(failed.status).toBe(500);
      expect(await statusOf(orderNo)).toBe("StockChecked");
      expect(await recordsOf(orderNo)).toEqual([]);
      expect(await numbersTaken()).toBe(taken);
      expect((await act("SUPPORT", taskId, "complete")).status).toBe(200);
      expect(await numbersTaken()).toBe(taken + 1);
    });
  });

  it("leaves a sample order the number it came with", async () => {
    const { orderNo, taskId } = await toSend();
    const seeded = DATA.orders
      .find((order) => order.header.no === orderNo)
      ?.documents.find((one) => one.type === "PROFORMA_INVOICE")?.number;
    expect(seeded).toBeDefined();

    await act("SUPPORT", taskId, "complete");

    expect((await flowOf(orderNo)).pi?.recordNo).toBe(seeded);
  });
});
