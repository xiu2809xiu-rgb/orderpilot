import {
  salesOrderResponseSchema,
  type Role,
  type SalesOrderDetail,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { demoEmail } from "../../src/auth/demo-accounts.js";
import { Database } from "../../src/database/database.js";
import { SalesOrder } from "../../src/modules/orders/domain/sales-order.js";
import {
  OrderHandoff,
  type HandoffAnswer,
} from "../../src/modules/orders/domain/order-handoff.js";
import { SalesOrderRepository } from "../../src/modules/orders/sales-order.repository.js";
import { handOverSubmittedOrders } from "../../src/modules/workflows/hand-over/hand-over-submitted-orders.js";
import { OrderWorkflowService } from "../../src/modules/workflows/order-workflow.service.js";
import { UserRepository } from "../../src/users/user.repository.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import {
  createTestApp,
  createTestContext,
  type TestApp,
  type TestContext,
} from "../support/test-app.js";

const O = `${API}/orders`;
const REQUEST = { ip: null, traceId: "hand-over-test" };

/** What was bound before area 2's class: it starts nothing. */
class StandIn extends OrderHandoff {
  submitted(): Promise<HandoffAnswer> {
    return Promise.resolve({ effect: "none" });
  }
  poVersionConfirmed(): Promise<HandoffAnswer> {
    return Promise.resolve({ effect: "none" });
  }
}

describe("handing over the orders submitted before area 2's handoff (ADR 0073, decision 14)", () => {
  /** The app as it was before the binding, where the orphans are made. */
  let before: TestApp;
  /** The app as it is now, where the script runs. */
  let now: TestContext;
  let support: Browser;
  const [customer] = syntheticDataset().customers;
  const [item] = syntheticDataset().items;
  if (!customer || !item) throw new Error("the set is empty");

  beforeAll(async () => {
    before = await createTestApp({}, [], (builder) =>
      builder.overrideProvider(OrderHandoff).useValue(new StandIn()),
    );
    now = await createTestContext();
  }, 60_000);
  beforeEach(async () => {
    await resetTestData();
    support = await demoSignIn(before, "SUPPORT" satisfies Role);
  }, 60_000);
  afterAll(async () => {
    await before.close();
    await now.close();
  });

  const post = (path: string, body: object) =>
    call(before, support, "post", path, { csrf: true, body });
  const detail = (res: { body: unknown }): SalesOrderDetail =>
    salesOrderResponseSchema.parse(res.body).data;
  const content = (externalDocumentNo: string, quantity = "5") => ({
    customerNo: customer.no,
    externalDocumentNo,
    orderDate: "2026-11-10",
    shipmentDate: null,
    prepaymentPercent: "30",
    lines: [{ itemNo: item.no, quantity, unitPrice: "12.50" }],
  });
  async function draft(po: string): Promise<string> {
    const res = await post(O, content(po));
    expect(res.status, res.text).toBe(201);
    return detail(res).orderNo;
  }
  async function orphan(po: string): Promise<string> {
    const orderNo = await draft(po);
    const res = await post(`${O}/${orderNo}/submit`, { version: 1 });
    expect(res.status, res.text).toBe(200);
    expect(await workflow().hasWorkflow(orderNo)).toBe(false);
    return orderNo;
  }
  const workflow = () => now.app.get(OrderWorkflowService);
  const tasks = () =>
    now.app.get(Database).client.workflowTask.findMany({
      where: { instance: { facts: { not: {} } } },
      select: { kind: true, createdAt: true, instance: true },
    });
  async function run() {
    const lines: string[] = [];
    const counts = await handOverSubmittedOrders(now.app, REQUEST, (line) =>
      lines.push(line),
    );
    return { counts, lines };
  }

  it("starts an orphan's workflow as its submit would have, and a second run starts nothing", async () => {
    const orderNo = await orphan("PO-ORPHAN-1");
    const submitter = await now.app
      .get(UserRepository)
      .findByEmail(demoEmail("SUPPORT"));
    const submit = (await auditEvents(before)).find(
      (event) =>
        event.entityId === orderNo && event.action === "order.submitted",
    );

    const first = await run();

    expect(first.counts).toEqual({ started: 1, none: 0, left: 0 });
    expect(first.lines).toEqual([`${orderNo}: started`]);
    expect(await workflow().snapshotOf(orderNo)).toMatchObject({
      status: "Confirmed",
      raisedByUserId: submitter?.id,
      enteredAt: submit?.occurredAt,
      orderTotal: "62.50",
      prepaymentDue: "18.75",
      poVersionNo: 1,
    });
    const opened = (await tasks()).filter(
      (task) => task.instance.orderRef === orderNo,
    );
    expect(opened.map((task) => task.kind)).toEqual(["CHECK_STOCK"]);
    expect(opened[0]?.createdAt.toISOString()).toBe(submit?.occurredAt);

    // The script names itself, beside the workflow's row, which names the submitter.
    const trail = (await auditEvents(before)).filter(
      (event) => event.entityId === orderNo,
    );
    const handed = trail.filter(
      (event) => event.action === "workflow.handed-over",
    );
    expect(handed).toHaveLength(1);
    expect(handed[0]).toMatchObject({
      actor: {
        kind: "system",
        name: "operator script hand-over-submitted-orders",
      },
      entityType: "Order",
      summary: `The operator script hand-over-submitted-orders started the workflow of ${orderNo}`,
      traceId: REQUEST.traceId,
    });
    expect(
      trail.find((event) => event.action === "workflow.started")?.changes,
    ).toMatchObject({ data: { onBehalfOfUserId: submitter?.id } });

    const events = (await auditEvents(before)).length;
    const second = await run();

    expect(second.counts).toEqual({ started: 0, none: 0, left: 0 });
    expect(second.lines).toEqual([]);
    expect((await auditEvents(before)).length).toBe(events);
  });

  it("starts an orphan on the PO version it holds now", async () => {
    const orderNo = await orphan("PO-ORPHAN-2");
    const revised = await post(`${O}/${orderNo}/po-versions`, {
      ...content("PO-ORPHAN-2", "4"),
      confirmed: true,
      expectedPoVersionNo: 1,
    });
    expect(revised.status, revised.text).toBeLessThan(300);

    expect((await run()).counts.started).toBe(1);

    expect(await workflow().snapshotOf(orderNo)).toMatchObject({
      orderTotal: "50.00",
      prepaymentDue: "15.00",
      poVersionNo: 2,
    });
  });

  it("leaves drafts and void orders alone", async () => {
    const open = await draft("PO-ORPHAN-3");
    const closed = await draft("PO-ORPHAN-4");
    await now.app.get(SalesOrderRepository).markVoid(closed, 1);

    expect((await run()).counts).toEqual({ started: 0, none: 0, left: 0 });

    expect(await workflow().hasWorkflow(open)).toBe(false);
    expect(await workflow().hasWorkflow(closed)).toBe(false);
  });

  it("leaves and names an order whose submitter no audit row gives, and still starts the next", async () => {
    const unknown = "SO-20261101-0001";
    const submitter = await now.app
      .get(UserRepository)
      .findByEmail(demoEmail("SUPPORT"));
    await now.app.get(SalesOrderRepository).insert(
      new SalesOrder({
        orderNo: unknown,
        navisionNo: null,
        captureState: "submitted",
        currencyCode: "USD",
        createdBy: submitter?.id ?? "",
        customerNo: customer.no,
        externalDocumentNo: "PO-ORPHAN-5",
        orderDate: "2026-11-01",
        shipmentDate: null,
        prepaymentPercent: "30",
        lines: [
          {
            lineNo: 1,
            itemNo: item.no,
            description: item.description,
            quantity: "5.000",
            unitPrice: "12.50",
            qtyToShip: "5.000",
          },
        ],
      }),
    );
    const known = await orphan("PO-ORPHAN-6");

    const { counts, lines } = await run();

    expect(counts).toEqual({ started: 1, none: 0, left: 1 });
    expect(lines).toEqual([
      `${unknown}: left, no audit row says who submitted it`,
      `${known}: started`,
    ]);
    expect(await workflow().hasWorkflow(unknown)).toBe(false);
  });

  it("leaves an order the handoff refuses, with its reason and no amount, and still starts the next", async () => {
    const refused = await orphan("PO-ORPHAN-7");
    const next = await orphan("PO-ORPHAN-8");
    // A sample's row, which the machine does not run, already holds the number.
    const client = now.app.get(Database).client;
    const sample = await client.workflowInstance.findFirstOrThrow();
    await client.workflowInstance.create({
      data: {
        definitionId: sample.definitionId,
        orderRef: refused,
        status: sample.status,
      },
    });

    const { counts, lines } = await run();

    expect(counts).toEqual({ started: 1, none: 0, left: 1 });
    expect(lines[0]).toMatch(new RegExp(`^${refused}: left, A sample order`));
    expect(lines[1]).toBe(`${next}: started`);
    expect(lines.join(" ")).not.toContain("62.50");
    // Only the order it started has the script's row; a refusal keeps none.
    const handed = (await auditEvents(before)).filter(
      (event) => event.action === "workflow.handed-over",
    );
    expect(handed.map((event) => event.entityId)).toEqual([next]);
  });
});
