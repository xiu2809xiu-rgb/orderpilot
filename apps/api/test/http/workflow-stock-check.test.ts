import {
  DEFAULT_ROLE_PERMISSIONS,
  ROLES,
  salesOrderResponseSchema,
  stockCheckResultSchema,
  type Role,
  type SalesOrderDetail,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuditService } from "../../src/audit/audit.service.js";
import { demoEmail } from "../../src/auth/demo-accounts.js";
import { Database } from "../../src/database/database.js";
import {
  confirmedFact,
  describeOrderHandoffContract,
  submittedFact,
} from "../../src/modules/orders/domain/order-handoff.contract.js";
import type { OrderActor } from "../../src/modules/workflows/domain/order-state-machine.js";
import { OrderWorkflowService } from "../../src/modules/workflows/order-workflow.service.js";
import { WorkflowOrderHandoff } from "../../src/modules/workflows/workflow-order-handoff.js";
import { WorkflowTaskRepository } from "../../src/modules/workflows/workflow-task.repository.js";
import { UserRepository } from "../../src/users/user.repository.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  type Browser,
} from "../support/auth.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

const O = `${API}/orders`;
const W = `${API}/workflows`;
const INFO = { ip: null, traceId: "stock-check-test" };
const PI_GONE =
  "The PI has gone out. Reverse and reissue it before confirming a new PO version.";

/** New on every run, so a database that keeps its rows still gives fresh order numbers. */
const RUN = Date.now().toString(36).toUpperCase();
let serial = 0;
const freshOrderNo = () => `SO-HANDOFF-${RUN}-${String((serial += 1))}`;

describe("area 2's order handoff, stock check and short-stock hold (#251, points 4 and 5)", () => {
  let t: TestApp;
  const sessions = new Map<Role, Browser>();
  const dataset = syntheticDataset();
  const [customer] = dataset.customers;
  const [item] = dataset.items;
  if (!customer || !item) throw new Error("the set is empty");

  const handoff = () => t.app.get(WorkflowOrderHandoff);
  const workflow = () => t.app.get(OrderWorkflowService);
  const database = () => t.app.get(Database);
  const within = <T>(work: () => Promise<T>) => database().transaction(work);

  const as = (role: Role): Browser => {
    const browser = sessions.get(role);
    if (!browser) throw new Error(`No session for ${role}`);
    return browser;
  };
  const actorOf = async (
    role: Role,
  ): Promise<OrderActor & { kind: "user" }> => {
    const user = await t.app.get(UserRepository).findByEmail(demoEmail(role));
    if (!user) throw new Error(`No demo user for ${role}`);
    return { kind: "user", userId: user.id, name: user.displayName, role };
  };

  /** Orders the contract's refusals use, walked to where each one is refused. */
  const refused = {
    afterThePi: "",
    heldByACheck: "",
    cancelled: "",
    sample: "",
  };

  /** An order area 1 has handed over, as its own transaction would hand it. */
  async function handedOver(): Promise<string> {
    const orderNo = freshOrderNo();
    await within(() => handoff().submitted(submittedFact(orderNo)));
    return orderNo;
  }

  async function prepareRefusals(): Promise<void> {
    const support = await actorOf("SUPPORT");
    refused.afterThePi = await handedOver();
    await workflow().apply(
      refused.afterThePi,
      { type: "STOCK_CHECKED", stockCoversOrder: true },
      await actorOf("PRODUCT_MANAGER"),
      INFO,
    );
    await workflow().apply(
      refused.afterThePi,
      { type: "PI_SENT" },
      support,
      INFO,
    );
    refused.heldByACheck = await handedOver();
    await workflow().apply(
      refused.heldByACheck,
      {
        type: "HOLD_RAISED",
        source: "check",
        ref: "CHK-CONTRACT",
        reason: "A cross-document check failed",
      },
      { kind: "system", name: "checks" },
      INFO,
    );
    refused.cancelled = await handedOver();
    await workflow().apply(
      refused.cancelled,
      { type: "CANCELLED", reason: "The customer withdrew the PO." },
      support,
      INFO,
    );
    // A seeded sample the machine never ran: its number is taken, and it has no state.
    for (const order of dataset.orders) {
      const no = order.header.no;
      if (
        (await workflow().hasWorkflow(no)) &&
        !(await workflow().snapshotOf(no))
      ) {
        refused.sample = no;
        break;
      }
    }
    if (!refused.sample) throw new Error("No sample without a state");
  }

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp();
    for (const role of ROLES) sessions.set(role, await demoSignIn(t, role));
    await prepareRefusals();
  });
  afterAll(async () => {
    await t.close();
  });

  describeOrderHandoffContract(
    "area 2's WorkflowOrderHandoff, on the test database",
    () => ({
      handoff: handoff(),
      freshOrderNo,
      within,
      hasWorkflow: (orderNo) => workflow().hasWorkflow(orderNo),
      refusals: [
        {
          name: "a PO version after the PI went out",
          call: () =>
            handoff().poVersionConfirmed(confirmedFact(refused.afterThePi)),
        },
        {
          name: "a PO version while a check holds the order",
          call: () =>
            handoff().poVersionConfirmed(confirmedFact(refused.heldByACheck)),
        },
        {
          name: "a PO version of a cancelled order",
          call: () =>
            handoff().poVersionConfirmed(confirmedFact(refused.cancelled)),
        },
        {
          name: "a submitted order whose number a sample uses",
          call: () => handoff().submitted(submittedFact(refused.sample)),
        },
        {
          name: "a submitted order whose total is not a number",
          call: () =>
            handoff().submitted(
              submittedFact(freshOrderNo(), { total: "twelve" }),
            ),
        },
      ],
      rollbackProbe: {
        // Stands for area 1's own write, its audit row, in the same transaction.
        writeBeforeCall: async (marker) => {
          await t.app.get(AuditService).record({
            actor: { kind: "system", name: "contract probe" },
            action: "contract.probe",
            entityType: "Order",
            entityId: marker,
            summary: `A write before the handoff for ${marker}`,
            traceId: INFO.traceId,
          });
        },
        readBack: async (marker) =>
          (await database().client.auditEvent.count({
            where: { entityId: marker },
          })) > 0,
      },
    }),
    ["within", "rollbackProbe", "hasWorkflow", "refusals"],
  );

  it("says why each refusal is refused, with no figure in the words", async () => {
    const reasons = [];
    for (const call of [
      () => handoff().poVersionConfirmed(confirmedFact(refused.afterThePi)),
      () => handoff().poVersionConfirmed(confirmedFact(refused.heldByACheck)),
      () => handoff().poVersionConfirmed(confirmedFact(refused.cancelled)),
      () => handoff().submitted(submittedFact(refused.sample)),
    ]) {
      reasons.push(
        await within(call).then(
          () => "not refused",
          (error: unknown) => (error as Error).message,
        ),
      );
    }

    expect(reasons).toEqual([
      PI_GONE,
      "The order is on hold. Clear its hold before confirming a new PO version.",
      "This order is finished, so a new PO version cannot change it.",
      "A sample order already uses this order number, so its workflow cannot start.",
    ]);
    expect(reasons.join(" ")).not.toMatch(/\d{2,}\.\d{2}/);
  });

  describe("over HTTP", () => {
    const send = (role: Role, path: string, body: object = {}) =>
      call(t, as(role), "post", path, { csrf: true, body });
    const detail = (res: { body: unknown }): SalesOrderDetail =>
      salesOrderResponseSchema.parse(res.body).data;
    const errorOf = (res: { body: unknown }) =>
      (res.body as { error: { code: string; message: string } }).error;
    const line = (quantity: string) => ({
      itemNo: item.no,
      quantity,
      unitPrice: "12.50",
    });
    let po = 0;
    const bodyOf = (externalDocumentNo: string, quantity: string) => ({
      customerNo: customer.no,
      externalDocumentNo,
      orderDate: "2026-11-10",
      shipmentDate: null,
      prepaymentPercent: "30",
      lines: [line(quantity)],
    });

    /** A stored order Support has submitted: 5 at 12.50, 30% before it ships. */
    async function submitted(): Promise<SalesOrderDetail> {
      const made = await send(
        "SUPPORT",
        O,
        bodyOf(`PO-K-${String((po += 1))}`, "5"),
      );
      expect(made.status, made.text).toBe(201);
      const res = await send("SUPPORT", `${O}/${detail(made).orderNo}/submit`, {
        version: 1,
      });
      expect(res.status, res.text).toBe(200);
      return detail(res);
    }
    const check = (role: Role, orderNo: string, stockCoversOrder: boolean) =>
      send(role, `${W}/orders/${orderNo}/stock-check`, { stockCoversOrder });
    const undo = (role: Role, orderNo: string) =>
      send(role, `${W}/orders/${orderNo}/stock-check/undo`);
    const confirmPo = (order: SalesOrderDetail, quantity: string) =>
      send("SUPPORT", `${O}/${order.orderNo}/po-versions`, {
        ...bodyOf(order.externalDocumentNo, quantity),
        confirmed: true,
        expectedPoVersionNo: 1,
      });
    const tasksOf = (orderNo: string) =>
      database().client.workflowTask.findMany({
        where: { instance: { orderRef: orderNo } },
        orderBy: { kind: "asc" },
        select: {
          id: true,
          kind: true,
          title: true,
          assigneeRole: true,
          status: true,
          completedAt: true,
        },
      });
    const openKinds = async (orderNo: string) =>
      (await tasksOf(orderNo))
        .filter((task) => task.status === "OPEN")
        .map((task) => task.kind);
    const eventsOf = async (orderNo: string, action: string) =>
      (await auditEvents(t)).filter(
        (event) => event.entityId === orderNo && event.action === action,
      );

    it("starts a submitted order at Confirmed, raised by its submitter, with the product manager's stock check", async () => {
      const order = await submitted();
      const support = await actorOf("SUPPORT");

      expect(await workflow().statusOf(order.orderNo)).toMatchObject({
        status: "Confirmed",
        holds: [],
        ownerRole: "PRODUCT_MANAGER",
      });
      expect(await workflow().snapshotOf(order.orderNo)).toMatchObject({
        prepaymentDue: "18.75",
        orderTotal: "62.50",
        poVersionNo: 1,
        raisedByUserId: support.userId,
      });
      expect(await tasksOf(order.orderNo)).toMatchObject([
        {
          kind: "CHECK_STOCK",
          title: "Check the stock",
          assigneeRole: "PRODUCT_MANAGER",
          status: "OPEN",
        },
      ]);
      const [started] = await eventsOf(order.orderNo, "workflow.started");
      expect(started?.actor).toEqual({ kind: "system", name: "order handoff" });
      // #500's review, point 8: the trail names whose submit it was.
      expect(started?.summary).toBe(
        `order handoff for ${support.name} started the workflow of ${order.orderNo}`,
      );
      expect(started?.changes).toMatchObject({
        data: {
          onBehalfOfUserId: support.userId,
          onBehalfOfName: support.name,
        },
      });
      const [kept] = await eventsOf(order.orderNo, "order.submitted");
      expect(kept?.changes).toMatchObject({ workflowEffect: "applied" });
    });

    it("starts nothing more when the same order is handed over again", async () => {
      const order = await submitted();

      const again = await within(() =>
        handoff().submitted(submittedFact(order.orderNo)),
      );

      expect(again).toEqual({ effect: "none" });
      expect(await eventsOf(order.orderNo, "workflow.started")).toHaveLength(1);
      expect(await tasksOf(order.orderNo)).toHaveLength(1);
    });

    it("opens Support's PI when the stock covers the order, and closes the check", async () => {
      const order = await submitted();

      const res = await check("PRODUCT_MANAGER", order.orderNo, true);

      expect(res.status, res.text).toBe(200);
      expect(
        stockCheckResultSchema.parse((res.body as { data: unknown }).data),
      ).toMatchObject({
        applied: true,
        orderNo: order.orderNo,
        stockCoversOrder: true,
        next: "SEND_PI",
      });
      expect(await workflow().statusOf(order.orderNo)).toMatchObject({
        status: "StockChecked",
        ownerRole: "SUPPORT",
      });
      expect(await tasksOf(order.orderNo)).toMatchObject([
        { kind: "CHECK_STOCK", status: "DONE" },
        {
          kind: "SEND_PI",
          title: "Check and send the PI",
          assigneeRole: "SUPPORT",
          status: "OPEN",
        },
      ]);
    });

    it("holds a short order for a revised PO, and asks Support to request it", async () => {
      const order = await submitted();

      const res = await check("PRODUCT_MANAGER", order.orderNo, false);

      expect(res.status, res.text).toBe(200);
      expect((res.body as { data: { next: string } }).data.next).toBe(
        "REQUEST_PO_REVISION",
      );
      expect(await workflow().statusOf(order.orderNo)).toMatchObject({
        status: "OnHold",
        holds: ["stock"],
        resumeTo: "StockChecked",
        ownerRole: "SUPPORT",
      });
      expect(await tasksOf(order.orderNo)).toMatchObject([
        { kind: "CHECK_STOCK", status: "DONE" },
        {
          kind: "REQUEST_PO_REVISION",
          title: "Ask the customer to revise the PO",
          assigneeRole: "SUPPORT",
          status: "OPEN",
        },
      ]);
      const [hold] = (
        await eventsOf(order.orderNo, "workflow.transition")
      ).filter((event) => event.summary.includes("HOLD_RAISED"));
      expect(hold?.actor).toEqual({ kind: "system", name: "stock check" });
    });

    it("lifts the hold on an undo, and opens the check again", async () => {
      const order = await submitted();
      await check("PRODUCT_MANAGER", order.orderNo, false);

      const res = await undo("PRODUCT_MANAGER", order.orderNo);

      expect(res.status, res.text).toBe(200);
      expect((res.body as { data: unknown }).data).toMatchObject({
        stockCoversOrder: null,
        next: null,
      });
      expect(await workflow().statusOf(order.orderNo)).toMatchObject({
        status: "Confirmed",
        holds: [],
      });
      expect(await openKinds(order.orderNo)).toEqual(["CHECK_STOCK"]);
    });

    it("lets Support mark the revised PO as asked for, and the order stays held", async () => {
      const order = await submitted();
      await check("PRODUCT_MANAGER", order.orderNo, false);
      const asked = (await tasksOf(order.orderNo)).find(
        (task) => task.kind === "REQUEST_PO_REVISION",
      );
      if (!asked) throw new Error("No task to ask for the revised PO");

      const res = await send("SUPPORT", `${W}/tasks/${asked.id}/complete`);

      expect(res.status, res.text).toBe(200);
      expect(await openKinds(order.orderNo)).toEqual([]);
      expect(await workflow().statusOf(order.orderNo)).toMatchObject({
        status: "OnHold",
        holds: ["stock"],
      });
    });

    it("sends a short order back to the stock check with its revised PO, and keeps the time Support asked", async () => {
      const order = await submitted();
      await check("PRODUCT_MANAGER", order.orderNo, false);
      const asked = (await tasksOf(order.orderNo)).find(
        (task) => task.kind === "REQUEST_PO_REVISION",
      );
      if (!asked) throw new Error("No task to ask for the revised PO");
      await send("SUPPORT", `${W}/tasks/${asked.id}/complete`);
      const askedAt = (await tasksOf(order.orderNo)).find(
        (task) => task.id === asked.id,
      )?.completedAt;

      const res = await confirmPo(order, "3");

      expect(res.status, res.text).toBe(201);
      const [kept] = await eventsOf(
        order.orderNo,
        "order.po_version_confirmed",
      );
      expect(kept?.changes).toMatchObject({ workflowEffect: "applied" });
      expect(await workflow().statusOf(order.orderNo)).toMatchObject({
        status: "Confirmed",
        holds: [],
        ownerRole: "PRODUCT_MANAGER",
      });
      expect(await workflow().snapshotOf(order.orderNo)).toMatchObject({
        poVersionNo: 2,
        orderTotal: "37.50",
        prepaymentDue: "11.25",
        stockCoversOrder: null,
      });
      expect(await openKinds(order.orderNo)).toEqual(["CHECK_STOCK"]);
      const after = (await tasksOf(order.orderNo)).find(
        (task) => task.id === asked.id,
      );
      expect(after?.completedAt).toEqual(askedAt);
    });

    it("refuses a PO version once the PI has gone, and keeps nothing of it", async () => {
      const order = await submitted();
      await check("PRODUCT_MANAGER", order.orderNo, true);
      await workflow().apply(
        order.orderNo,
        { type: "PI_SENT" },
        await actorOf("SUPPORT"),
        INFO,
      );

      const res = await confirmPo(order, "3");

      expect(res.status, res.text).toBe(409);
      expect(errorOf(res).message).toBe(PI_GONE);
      expect(
        await eventsOf(order.orderNo, "order.po_version_confirm.refused"),
      ).toHaveLength(1);
      expect(
        await eventsOf(order.orderNo, "order.po_version_confirmed"),
      ).toHaveLength(0);
      const stored = detail(
        await call(t, as("SUPPORT"), "get", `${O}/${order.orderNo}`),
      );
      expect(stored.poVersionNo).toBe(1);
      expect(await workflow().snapshotOf(order.orderNo)).toMatchObject({
        status: "AwaitingPayment",
        poVersionNo: 1,
        orderTotal: "62.50",
      });
    });

    it("lets only the product manager check the stock, and audits every refusal", async () => {
      const order = await submitted();
      const guarded = ROLES.filter(
        (role) => !DEFAULT_ROLE_PERMISSIONS[role].includes("tasks.complete"),
      );
      const others = ROLES.filter(
        (role) =>
          role !== "PRODUCT_MANAGER" &&
          DEFAULT_ROLE_PERMISSIONS[role].includes("tasks.complete"),
      );
      expect(guarded.length).toBeGreaterThan(0);
      expect(others.length).toBeGreaterThan(0);
      const permissionRefusals = async () =>
        (await auditEvents(t)).filter(
          (event) => event.action === "auth.permission.refused",
        ).length;

      for (const role of guarded) {
        const before = await permissionRefusals();
        const res = await check(role, order.orderNo, true);
        expect(res.status, `${role} ${res.text}`).toBe(403);
        expect(await permissionRefusals()).toBe(before + 1);
      }
      for (const role of others) {
        const res = await check(role, order.orderNo, true);
        expect(res.status, `${role} ${res.text}`).toBe(403);
      }

      expect(
        await eventsOf(order.orderNo, "workflow.transition.refused"),
      ).toHaveLength(others.length);
      expect(await workflow().statusOf(order.orderNo)).toMatchObject({
        status: "Confirmed",
      });
      expect(await openKinds(order.orderNo)).toEqual(["CHECK_STOCK"]);
    });

    it("refuses a sample the machine does not run, and a second answer, with an audited 409", async () => {
      const order = await submitted();
      await check("PRODUCT_MANAGER", order.orderNo, true);

      const sample = await check("PRODUCT_MANAGER", refused.sample, true);
      const twice = await check("PRODUCT_MANAGER", order.orderNo, false);

      expect(sample.status, sample.text).toBe(409);
      expect(twice.status, twice.text).toBe(409);
      expect(
        await eventsOf(refused.sample, "workflow.transition.refused"),
      ).not.toHaveLength(0);
      expect(await openKinds(order.orderNo)).toEqual(["SEND_PI"]);
    });

    // #500's review, point 7: the role comes first, so it tells nothing apart.
    it("gives a role that may not check the same audited 403 for a sample as for a running order", async () => {
      const order = await submitted();
      const role = ROLES.find(
        (r) =>
          r !== "PRODUCT_MANAGER" &&
          DEFAULT_ROLE_PERMISSIONS[r].includes("tasks.complete"),
      );
      if (!role) throw new Error("No other role completes tasks");
      const refusalsOf = async (orderNo: string) =>
        (await eventsOf(orderNo, "workflow.transition.refused")).filter(
          (event) =>
            (event.changes as { code?: string } | null)?.code === "FORBIDDEN",
        ).length;
      const before = await refusalsOf(refused.sample);

      const onSample = await check(role, refused.sample, true);
      const onRunning = await check(role, order.orderNo, true);
      const undoSample = await undo(role, refused.sample);

      expect(onSample.status, onSample.text).toBe(403);
      expect(onRunning.status, onRunning.text).toBe(403);
      expect(undoSample.status, undoSample.text).toBe(403);
      expect(errorOf(onSample)).toMatchObject({
        code: errorOf(onRunning).code,
      });
      expect(await refusalsOf(refused.sample)).toBe(before + 2);
      expect(await refusalsOf(order.orderNo)).toBe(1);
    });

    it("keeps the SPR path for a sample with a suggested SPR", async () => {
      let short = "";
      for (const order of dataset.orders) {
        const state = await workflow().snapshotOf(order.header.no);
        if (
          state?.status === "StockChecked" &&
          state.stockCoversOrder === false
        ) {
          short = order.header.no;
          break;
        }
      }
      expect(short, "a seeded short sample").not.toBe("");
      const undone = await undo("PRODUCT_MANAGER", short);
      expect(undone.status, undone.text).toBe(200);

      const res = await check("PRODUCT_MANAGER", short, false);

      expect(res.status, res.text).toBe(200);
      expect((res.body as { data: { next: string } }).data.next).toBe(
        "RAISE_SPR",
      );
      expect(await workflow().statusOf(short)).toMatchObject({
        status: "StockChecked",
        holds: [],
      });
      expect(await openKinds(short)).toContain("RAISE_SPR");
    });

    describe("on area 2's screens (prompt 020)", () => {
      const get = (role: Role, path: string) => call(t, as(role), "get", path);
      const flowOf = (orderNo: string) =>
        get("SUPPORT", `${W}/orders/${orderNo}/flow`);
      interface Row {
        orderNo: string | null;
        kind: string;
        customerName?: string;
        overdue: boolean;
        amount?: { masked: boolean; value: string | null };
      }
      const rowsOf = async (role: Role, kind: string) => {
        const res = await get(role, `${W}/tasks?kind=${kind}&pageSize=200`);
        expect(res.status, res.text).toBe(200);
        return (res.body as { data: Row[] }).data;
      };
      const stateOf = (res: { body: unknown }) =>
        Object.fromEntries(
          (
            res.body as {
              data: { steps: { key: string; state: string }[] };
            }
          ).data.steps.map((step) => [step.key, step.state]),
        );

      it("serves a submitted order's flow, waiting on the product manager's stock check", async () => {
        const order = await submitted();

        const res = await flowOf(order.orderNo);

        expect(res.status, res.text).toBe(200);
        const flow = (
          res.body as {
            data: {
              order: { no: string; customerName: string };
              steps: { key: string; state: string; ownerRole: string }[];
              documents: unknown[];
            };
          }
        ).data;
        expect(flow.order).toMatchObject({
          no: order.orderNo,
          customerName: customer.name,
        });
        expect(
          flow.steps.find((step) => step.state === "current"),
        ).toMatchObject({ key: "stock-checked", ownerRole: "PRODUCT_MANAGER" });
        expect(stateOf(res)).toMatchObject({
          "po-received": "done",
          "fields-confirmed": "done",
        });
        expect(flow.documents).toEqual([]);
      });

      it("gives the stock check its lines beside the stock available, then the answer while it stands", async () => {
        const order = await submitted();
        interface Check {
          stockCoversOrder: boolean | null;
          lines: {
            itemNo: string;
            quantity: string;
            availableStock: string | null;
          }[];
        }
        const checkOf = async (role: Role = "PRODUCT_MANAGER") => {
          const res = await get(role, `${W}/orders/${order.orderNo}/flow`);
          expect(res.status, res.text).toBe(200);
          return (res.body as { data: { stockCheck: Check | null } }).data
            .stockCheck;
        };

        const open = await checkOf();
        expect(open?.stockCoversOrder).toBeNull();
        expect(open?.lines).toHaveLength(1);
        expect(open?.lines[0]).toMatchObject({ itemNo: item.no });
        expect(Number(open?.lines[0]?.quantity)).toBe(5);
        expect(open?.lines[0]?.availableStock).toMatch(/^-?\d+(\.\d+)?$/);
        // No price goes with it, to any role.
        expect(JSON.stringify(await checkOf("WAREHOUSE"))).not.toContain(
          "12.5",
        );

        const short = await check("PRODUCT_MANAGER", order.orderNo, false);
        expect(short.status, short.text).toBe(200);
        expect((await checkOf())?.stockCoversOrder).toBe(false);

        const back = await undo("PRODUCT_MANAGER", order.orderNo);
        expect(back.status, back.text).toBe(200);
        expect((await checkOf())?.stockCoversOrder).toBeNull();
      });

      it("has the Orders API name the team that holds it, with the stage, and move it on with the stock check", async () => {
        const order = await submitted();
        const read = async () =>
          detail(await get("WAREHOUSE", `${O}/${order.orderNo}`));

        expect(await read()).toMatchObject({
          workflowStatus: "Fields confirmed",
          workflowOwnerRole: "PRODUCT_MANAGER",
        });
        const covered = await check("PRODUCT_MANAGER", order.orderNo, true);
        expect(covered.status, covered.text).toBe(200);
        expect(await read()).toMatchObject({
          workflowStatus: "Stock checked",
          workflowOwnerRole: "SUPPORT",
        });
      });

      it("has the Orders API say whether the order takes another PO version, just as the confirmation answers", async () => {
        const order = await submitted();
        const revision = async () =>
          detail(await get("SUPPORT", `${O}/${order.orderNo}`)).poRevision;
        expect(await revision()).toBe("open");

        await check("PRODUCT_MANAGER", order.orderNo, false);
        expect(await revision()).toBe("open");
        const revised = await confirmPo(order, "3");
        expect(revised.status, revised.text).toBe(201);

        await check("PRODUCT_MANAGER", order.orderNo, true);
        expect(await revision()).toBe("open");
        const pi = (await tasksOf(order.orderNo)).find(
          (task) => task.kind === "SEND_PI" && task.status === "OPEN",
        );
        const sent = await send(
          "SUPPORT",
          `${W}/tasks/${String(pi?.id)}/complete`,
        );
        expect(sent.status, sent.text).toBe(200);

        expect(await revision()).toBe("pi-sent");
        const late = await send(
          "SUPPORT",
          `${O}/${order.orderNo}/po-versions`,
          {
            ...bodyOf(order.externalDocumentNo, "2"),
            confirmed: true,
            expectedPoVersionNo: 2,
          },
        );
        expect(late.status, late.text).toBe(409);
        expect(errorOf(late).message).toBe(PI_GONE);
      });

      it("still has no flow for a stored order that is only a draft", async () => {
        const made = await send(
          "SUPPORT",
          O,
          bodyOf(`PO-K-${String((po += 1))}`, "5"),
        );
        expect(made.status, made.text).toBe(201);

        const res = await flowOf(detail(made).orderNo);

        expect(res.status, res.text).toBe(404);
      });

      it("lists the stock check in the product manager's own tasks, with the customer", async () => {
        const order = await submitted();

        const mine = (await rowsOf("PRODUCT_MANAGER", "CHECK_STOCK")).find(
          (row) => row.orderNo === order.orderNo,
        );

        expect(mine).toMatchObject({
          kind: "CHECK_STOCK",
          customerName: customer.name,
          overdue: false,
        });
        // Masked or not by area 4's rule for the role, the figure is the order's.
        expect(mine?.amount?.value).toBe(mine?.amount?.masked ? null : "62.50");
      });

      it("lists Support's request for a revised PO once the stock is short, and the held order keeps its flow", async () => {
        const order = await submitted();
        const short = await check("PRODUCT_MANAGER", order.orderNo, false);
        expect(short.status, short.text).toBe(200);

        const theirs = await rowsOf("SUPPORT", "REQUEST_PO_REVISION");
        const pm = await rowsOf("PRODUCT_MANAGER", "CHECK_STOCK");

        expect(theirs.map((row) => row.orderNo)).toContain(order.orderNo);
        expect(pm.map((row) => row.orderNo)).not.toContain(order.orderNo);
        // Held for the revised PO, it stays on the stock step, waiting on Support.
        const res = await flowOf(order.orderNo);
        expect(res.status, res.text).toBe(200);
        const steps = (
          res.body as {
            data: {
              steps: { key: string; state: string; ownerRole: string }[];
            };
          }
        ).data.steps;
        expect(steps.find((step) => step.state === "current")).toMatchObject({
          key: "stock-checked",
          ownerRole: "SUPPORT",
        });
      });

      describe("Support's cancel of a short-stock hold (step 5)", () => {
        const WHY = "The customer will not revise the PO";
        const cancel = (role: Role, orderNo: string, reason = WHY) =>
          send(role, `${W}/orders/${orderNo}/cancel`, { reason });
        const refusals = (orderNo: string) =>
          eventsOf(orderNo, "workflow.transition.refused");
        async function heldShort(): Promise<SalesOrderDetail> {
          const order = await submitted();
          const short = await check("PRODUCT_MANAGER", order.orderNo, false);
          expect(short.status, short.text).toBe(200);
          return order;
        }

        it("cancels the held order with Support's reason, cancels its open tasks and keeps where it stopped", async () => {
          const order = await heldShort();

          const res = await cancel("SUPPORT", order.orderNo);

          expect(res.status, res.text).toBe(200);
          expect((res.body as { data: unknown }).data).toEqual({
            applied: true,
            message: "Cancelled.",
            orderNo: order.orderNo,
            status: "Cancelled",
          });
          expect(await workflow().statusOf(order.orderNo)).toMatchObject({
            status: "Cancelled",
            holds: [],
            open: false,
            cancelled: { atStep: "stock-checked", reason: WHY },
          });
          expect(await tasksOf(order.orderNo)).toMatchObject([
            { kind: "CHECK_STOCK", status: "DONE" },
            { kind: "REQUEST_PO_REVISION", status: "CANCELLED" },
          ]);
          const [moved] = (
            await eventsOf(order.orderNo, "workflow.transition")
          ).filter((event) => event.summary.includes("CANCELLED"));
          expect(moved?.changes).toMatchObject({
            from: "OnHold",
            to: "Cancelled",
            reason: WHY,
          });

          const flow = await flowOf(order.orderNo);
          expect(flow.status, flow.text).toBe(200);
          const data = (
            flow.body as {
              data: {
                cancelled: { reason: string } | null;
                stockCheck: unknown;
              };
            }
          ).data;
          expect(data.cancelled?.reason).toBe(WHY);
          expect(data.stockCheck).toBeNull();
          // The Orders page keeps the label, and no team holds the order now.
          const row = await get("SUPPORT", `${API}/orders/${order.orderNo}`);
          expect((row.body as { data: unknown }).data).toMatchObject({
            workflowStatus: "Cancelled",
            workflowOwnerRole: null,
          });
          expect(stateOf(flow)).toMatchObject({
            "po-received": "done",
            "fields-confirmed": "done",
            "stock-checked": "skipped",
            "pi-sent": "skipped",
          });
          expect(
            (await rowsOf("SUPPORT", "REQUEST_PO_REVISION")).map(
              (row) => row.orderNo,
            ),
          ).not.toContain(order.orderNo);
        });

        it("offers the cancel on the flow only while the short-stock hold alone keeps the order", async () => {
          const order = await heldShort();
          const cancellable = async () =>
            (
              (await flowOf(order.orderNo)).body as {
                data: { stockCheck: { cancellable: boolean } | null };
              }
            ).data.stockCheck?.cancellable;

          expect(await cancellable()).toBe(true);
          await workflow().apply(
            order.orderNo,
            {
              type: "HOLD_RAISED",
              source: "payment",
              reason: "The bank details changed",
            },
            { kind: "system", name: "bank-detail control" },
            INFO,
          );
          expect(await cancellable()).toBe(false);
        });

        it("refuses a cancel with no reason, on an order not held, and on a hold of another source, auditing each refusal with no figure", async () => {
          const blank = await heldShort();
          const noReason = await cancel("SUPPORT", blank.orderNo, "   ");
          expect(noReason.status, noReason.text).toBe(400);
          expect(await workflow().statusOf(blank.orderNo)).toMatchObject({
            status: "OnHold",
          });

          const open = await submitted();
          const notHeld = await cancel("SUPPORT", open.orderNo);
          expect(notHeld.status, notHeld.text).toBe(409);
          expect(errorOf(notHeld).message).not.toMatch(/\d/);
          expect(await refusals(open.orderNo)).toHaveLength(1);
          expect(await workflow().statusOf(open.orderNo)).toMatchObject({
            status: "Confirmed",
          });

          const both = await heldShort();
          await workflow().apply(
            both.orderNo,
            {
              type: "HOLD_RAISED",
              source: "payment",
              reason: "The bank details changed",
            },
            { kind: "system", name: "bank-detail control" },
            INFO,
          );
          const twoHolds = await cancel("SUPPORT", both.orderNo);
          expect(twoHolds.status, twoHolds.text).toBe(409);
          expect(errorOf(twoHolds).message).not.toMatch(/\d/);
          expect(await refusals(both.orderNo)).toHaveLength(1);
          expect(await workflow().statusOf(both.orderNo)).toMatchObject({
            status: "OnHold",
            holds: ["stock", "payment"],
          });
          expect(await openKinds(both.orderNo)).toEqual([
            "REQUEST_PO_REVISION",
          ]);

          const before = (await refusals(refused.sample)).length;
          const sample = await cancel("SUPPORT", refused.sample);
          expect(sample.status, sample.text).toBe(409);
          expect(await refusals(refused.sample)).toHaveLength(before + 1);
          const unknown = await cancel("SUPPORT", "SO-20200101-0001");
          expect(unknown.status, unknown.text).toBe(404);
        });

        it("refuses the wrong role before it says anything of the order, a sample or an unknown one included, and audits it (#616)", async () => {
          for (const role of [
            "PRODUCT_MANAGER",
            "APPROVER",
            "WAREHOUSE",
            "FINANCE",
            "LOGISTICS",
          ] as const) {
            for (const orderNo of [refused.sample, "SO-20200101-0002"]) {
              const before = (await refusals(orderNo)).length;
              const res = await cancel(role, orderNo);
              expect(res.status, `${role} ${orderNo}`).toBe(403);
              const rows = await refusals(orderNo);
              expect(rows, `${role} ${orderNo}`).toHaveLength(before + 1);
              expect(rows.map((row) => row.actor)).toContainEqual(
                expect.objectContaining({ kind: "user", role }),
              );
            }
          }
        });

        it("lets only Support cancel, refusing anyone else first whether or not the order is held", async () => {
          const held = await heldShort();
          const open = await submitted();

          for (const order of [held, open]) {
            const res = await cancel("PRODUCT_MANAGER", order.orderNo);
            expect(res.status, res.text).toBe(403);
            expect(await refusals(order.orderNo)).toHaveLength(1);
          }
          expect(await workflow().statusOf(held.orderNo)).toMatchObject({
            status: "OnHold",
          });
          expect(await openKinds(held.orderNo)).toEqual([
            "REQUEST_PO_REVISION",
          ]);
        });
      });
    });

    describe("the review of #500", () => {
      const CHECKS = { kind: "system", name: "checks" } as const;
      const askedOf = async (orderNo: string) => {
        const asked = (await tasksOf(orderNo)).find(
          (task) => task.kind === "REQUEST_PO_REVISION",
        );
        if (!asked) throw new Error("No task to ask for the revised PO");
        return asked;
      };

      it("refuses to undo a stock check once an SPR was raised on it, and audits it (point 3)", async () => {
        const order = await submitted();
        const pm = await actorOf("PRODUCT_MANAGER");
        await workflow().apply(
          order.orderNo,
          { type: "STOCK_CHECKED", stockCoversOrder: false },
          pm,
          INFO,
        );
        await workflow().apply(order.orderNo, { type: "SPR_RAISED" }, pm, INFO);
        await workflow().decideSpr(
          order.orderNo,
          { type: "SPR_REJECTED", reason: "The quantity is wrong" },
          {
            recordNo: `SPR-${order.orderNo}`,
            amount: "62.50",
            requesterUserId: pm.userId,
          },
          await actorOf("APPROVER"),
          INFO,
        );

        const res = await undo("PRODUCT_MANAGER", order.orderNo);

        expect(res.status, res.text).toBe(409);
        expect(errorOf(res).message).toContain(
          "an SPR was raised on this stock check",
        );
        const refusals = await eventsOf(
          order.orderNo,
          "workflow.transition.refused",
        );
        expect(
          refusals.map((e) => (e.changes as { event?: string }).event),
        ).toContain("STOCK_CHECK_UNDONE");
        expect(await workflow().snapshotOf(order.orderNo)).toMatchObject({
          status: "StockChecked",
          sprRaised: true,
        });
      });

      it("keeps a stock hold with Support while a check holds the order too, and drops the request with the hold (points 4 and 5)", async () => {
        const order = await submitted();
        await check("PRODUCT_MANAGER", order.orderNo, false);
        const openOnOrder = async () =>
          (await t.app.get(WorkflowTaskRepository).open())
            .filter((task) => task.orderRef === order.orderNo)
            .map((task) => task.kind);
        await workflow().apply(
          order.orderNo,
          {
            type: "HOLD_RAISED",
            source: "check",
            ref: "CHK-R500",
            reason: "A cross-document check failed",
          },
          CHECKS,
          INFO,
        );

        expect(await workflow().statusOf(order.orderNo)).toMatchObject({
          holds: ["stock", "check:CHK-R500"],
          currentStep: "stock-checked",
          ownerRole: "SUPPORT",
        });
        expect(await openOnOrder()).toEqual(["REQUEST_PO_REVISION"]);

        await workflow().apply(
          order.orderNo,
          { type: "HOLD_CLEARED", source: "stock" },
          CHECKS,
          INFO,
        );

        // Still OPEN in its row, but with no stock hold nobody can act on it.
        expect(await openOnOrder()).toEqual([]);
      });

      it("refuses Support's undo of the request once the hold has lifted, and audits it (point 5)", async () => {
        const order = await submitted();
        await check("PRODUCT_MANAGER", order.orderNo, false);
        const asked = await askedOf(order.orderNo);
        const done = await send("SUPPORT", `${W}/tasks/${asked.id}/complete`);
        expect(done.status, done.text).toBe(200);
        const lifted = await undo("PRODUCT_MANAGER", order.orderNo);
        expect(lifted.status, lifted.text).toBe(200);

        const res = await send("SUPPORT", `${W}/tasks/${asked.id}/undo`);

        expect(res.status, res.text).toBe(409);
        expect(await openKinds(order.orderNo)).toEqual(["CHECK_STOCK"]);
        const refusals = (await auditEvents(t)).filter(
          (event) =>
            event.entityId === asked.id &&
            event.action === "workflows.task.refused",
        );
        expect(refusals.map((e) => e.changes)).toContainEqual(
          expect.objectContaining({ reason: "not-held-for-stock" }),
        );
      });

      it("lets Support undo the request while the order is still held for stock (point 5)", async () => {
        const order = await submitted();
        await check("PRODUCT_MANAGER", order.orderNo, false);
        const asked = await askedOf(order.orderNo);
        await send("SUPPORT", `${W}/tasks/${asked.id}/complete`);

        const res = await send("SUPPORT", `${W}/tasks/${asked.id}/undo`);

        expect(res.status, res.text).toBe(200);
        expect(await openKinds(order.orderNo)).toEqual(["REQUEST_PO_REVISION"]);
      });

      it("names who confirmed a revised PO on the workflow's audit row (point 8)", async () => {
        const order = await submitted();
        const support = await actorOf("SUPPORT");
        await check("PRODUCT_MANAGER", order.orderNo, false);

        const res = await confirmPo(order, "3");

        expect(res.status, res.text).toBe(201);
        const [revised] = (
          await eventsOf(order.orderNo, "workflow.transition")
        ).filter((event) => event.summary.includes("PO_REVISED"));
        expect(revised?.summary).toMatch(
          new RegExp(`^order handoff for ${support.name}: PO_REVISED`),
        );
        expect(revised?.changes).toMatchObject({
          data: {
            poVersionNo: "2",
            onBehalfOfUserId: support.userId,
            onBehalfOfName: support.name,
          },
        });
      });

      it("refuses a total too large for its prepayment with an audited refusal, not a 500 (point 6)", async () => {
        const orderNo = freshOrderNo();

        const refusal = await within(() =>
          handoff().submitted(
            submittedFact(orderNo, {
              total: "999999999999999.9999",
              prepaymentPercent: "100",
            }),
          ),
        ).then(
          () => null,
          (error: unknown) => error,
        );

        expect(refusal).toMatchObject({ code: "CONFLICT" });
        expect(await workflow().hasWorkflow(orderNo)).toBe(false);
      });
    });
  });
});
