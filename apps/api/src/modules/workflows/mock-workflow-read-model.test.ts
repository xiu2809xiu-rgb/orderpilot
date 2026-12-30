import {
  INBOX_ROLES,
  orderSourceOf,
  unmaskedOrderFlowSchema,
  sprDetailSchema,
  workflowReminderSchema,
  unmaskedWorkflowTaskSchema,
} from "@orderpilot/shared";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import type { DocumentConfigRepository } from "./document-config.repository.js";
import { SprSuggestion } from "./domain/spr-suggestion.js";
import { MockApprovalPolicy } from "./mock/mock-approval-policy.js";
import { MockWorkflowReadModel } from "./mock-workflow-read-model.js";
import type { SprRecordRepository } from "./spr-record.repository.js";
import type { SprRoutingService } from "./spr-routing.service.js";
import { WorkflowsService } from "./workflows.service.js";

const dataset = createSyntheticDataset();
const model = new MockWorkflowReadModel(() => dataset);
const orders = dataset.orders;

describe("the mock read model", () => {
  it("gives every inbox role a full inbox of valid tasks", async () => {
    for (const role of INBOX_ROLES) {
      const tasks = await model.tasksFor(role);
      expect(tasks.length, role).toBeGreaterThanOrEqual(8);
      for (const task of tasks) {
        expect(
          unmaskedWorkflowTaskSchema.safeParse(task).success,
          task.id,
        ).toBe(true);
        expect(task.assigneeRole).toBe(role);
        expect(task.customerName).toBeTruthy();
        expect(task.priority).toBeTruthy();
        // What keeps a sample out of the menu's count (#703): it names its order.
        expect(task.orderNo).not.toBeNull();
        expect(orderSourceOf(task.orderNo ?? ""), task.id).toBe("sample");
      }
    }
  });

  it("builds a valid flow for every sample order, with one current step at most", async () => {
    for (const order of orders) {
      const flow = await model.flowOf(order.header.no);
      expect(
        unmaskedOrderFlowSchema.safeParse(flow).success,
        order.header.no,
      ).toBe(true);
      const current = flow?.steps.filter((step) => step.state === "current");
      expect(current?.length).toBeLessThanOrEqual(1);
    }
    expect(await model.flowOf("SO-9999")).toBeNull();
  });

  it("shows the prepayment due on an order that waits for one, and the paid one after", async () => {
    const waiting = orders.find((o) => o.scenario.kind === "awaiting-payment");
    if (waiting?.scenario.kind !== "awaiting-payment") throw new Error("none");
    const flow = await model.flowOf(waiting.header.no);
    expect(flow?.payment.amountDue).toBe(waiting.scenario.amountDue);
    expect(flow?.payment.confirmations).toHaveLength(0);

    const paid = dataset.payments.find((p) => p.status === "confirmed");
    const afterwards = await model.flowOf(paid?.orderNo ?? "");
    expect(afterwards?.payment.confirmations.map((c) => c.id)).toContain(
      paid?.id,
    );
  });

  it("never shows the payment step done while a payment task is open", async () => {
    const payable = dataset.tasks.filter((t) => t.kind === "CONFIRM_PAYMENT");
    expect(payable.length).toBeGreaterThan(0);
    for (const task of payable) {
      const flow = await model.flowOf(task.orderNo ?? "");
      const step = flow?.steps.find((s) => s.key === "payment-confirmed");
      expect(step?.state, task.orderNo ?? "").toBe("current");
      expect(step?.completedAt).toBeNull();
    }
  });

  it("does not call a step paid when an order on credit terms has paid nothing", async () => {
    const credit = orders.filter(
      (o) =>
        Number(o.header.prepaymentPercent) === 0 &&
        o.sampleScreenState === "sample-ready-to-pick",
    );
    expect(credit.length).toBeGreaterThan(0);
    for (const order of credit) {
      const flow = await model.flowOf(order.header.no);
      const step = flow?.steps.find((s) => s.key === "payment-confirmed");
      expect(step?.state, order.header.no).toBe("upcoming");
    }
  });

  it("numbers the SPRs the OrderPilot way, with Business Central's number beside", async () => {
    const approved = dataset.sprs.find((s) => s.status === "approved");
    const suggested = dataset.sprs.find((s) => s.status === "suggested");
    const spr = await model.sprByRecordNo(approved?.recordNo ?? "");
    expect(spr?.ref).toEqual({
      recordNo: approved?.recordNo,
      navisionNo: approved?.navisionNo,
    });
    expect(spr?.ref.navisionNo).toMatch(/^PO-\d{4}$/);
    expect((await model.sprByRecordNo(suggested?.recordNo ?? ""))?.ref).toEqual(
      { recordNo: suggested?.recordNo, navisionNo: null },
    );
    const origins = spr?.fields.map((field) => [field.key, field.origin]);
    expect(origins).toContainEqual(["quantity", "suggested"]);
    expect(origins).toContainEqual(["deliveryTerms", "default"]);
  });

  it("holds every SPR to the formula in prompt 002", async () => {
    for (const row of dataset.sprs) {
      const spr = await model.sprByRecordNo(row.recordNo);
      const item = dataset.items.find((i) => i.no === row.itemNo);
      if (!spr || !item) throw new Error("missing");
      // The basis is the stock when it was raised. Once the SPR is approved
      // the item moves on (its order joins the figures), so only a request
      // still waiting matches the item as it is now.
      const figures = row.status === "approved" ? row.basis : item;
      // The order half follows the formula; the run rate and cover come from the item.
      const { runRate3m, monthsOfCover, ...shortfall } = spr.basis;
      expect({ runRate3m, monthsOfCover }).toEqual({
        runRate3m: item.runRate3m,
        monthsOfCover: item.monthsOfCover,
      });
      expect(shortfall).toEqual(
        SprSuggestion.fromShortfall({
          ordered: row.basis.ordered,
          inventory: figures.inventory,
          qtyOnSalesOrder: figures.qtyOnSalesOrder,
          qtyOnPurchOrder: figures.qtyOnPurchOrder,
        }),
      );
    }
  });

  it("keeps each reminder valid and with its own role", async () => {
    for (const role of INBOX_ROLES) {
      const reminders = await model.remindersFor(role);
      for (const reminder of reminders) {
        expect(workflowReminderSchema.safeParse(reminder).success).toBe(true);
        expect(reminder.toRole).toBe(role);
      }
    }
  });

  it("says on each SPR task what its SPR would buy", async () => {
    const tasks = (await model.tasksFor("APPROVER")).filter(
      (task) => task.kind === "APPROVE_SPR" && task.ref,
    );
    expect(tasks.length).toBeGreaterThan(0);
    for (const task of tasks) {
      const spr = await model.sprByRecordNo(task.ref?.recordNo ?? "");
      expect(task.spr, task.id).toEqual({
        itemNo: spr?.item.no,
        itemDescription: spr?.item.description,
        quantity: spr?.quantity,
        monthsOfCover: spr?.basis.monthsOfCover,
      });
    }
  });

  it("gives a reminder about an SPR the SPR's number, so it opens the SPR", async () => {
    const tasks = await model.tasksFor("APPROVER");
    const reminders = await model.remindersFor("APPROVER");
    const withRef = reminders.filter((reminder) => reminder.ref);
    expect(withRef.length).toBeGreaterThan(0);
    for (const reminder of withRef) {
      const task = tasks.find((t) => t.orderNo === reminder.orderNo && t.ref);
      expect(reminder.ref).toEqual(task?.ref);
    }
  });

  it("says on a reminder about an SPR what the SPR would buy, as its task does", async () => {
    const tasks = await model.tasksFor("APPROVER");
    const reminders = await model.remindersFor("APPROVER");
    const withSpr = reminders.filter((reminder) => reminder.spr);
    expect(withSpr.length).toBeGreaterThan(0);
    for (const reminder of withSpr) {
      const task = tasks.find((t) => t.orderNo === reminder.orderNo && t.spr);
      expect(reminder.spr, reminder.id).toEqual(task?.spr);
    }
    const payments = await model.remindersFor("FINANCE");
    expect(payments.some((reminder) => reminder.spr)).toBe(false);
  });

  it("follows the dataset when the day, and so the set, changes", async () => {
    let current = createSyntheticDataset({ referenceDate: "2026-11-02" });
    const moving = new MockWorkflowReadModel(() => current);
    const before = await moving.tasksFor("FINANCE");
    current = createSyntheticDataset({ referenceDate: "2026-11-23" });
    const after = await moving.tasksFor("FINANCE");
    expect(after.map((t) => t.dueAt)).not.toEqual(before.map((t) => t.dueAt));
    expect((await moving.flowOf("SO-0001"))?.order.orderDate).toBe(
      current.orders[0]?.header.orderDate,
    );
  });
});

describe("the service over the mock", () => {
  const config = {
    list: () => Promise.resolve([]),
  } as unknown as DocumentConfigRepository;
  const service = new WorkflowsService(
    model,
    new MockApprovalPolicy(),
    config,
    {
      findByOrder: () => Promise.resolve(null),
      settled: () => Promise.resolve(new Set<string>()),
    } as unknown as SprRecordRepository,
    {
      groupOf: () => Promise.resolve({ approvers: [], reason: null }),
    } as unknown as SprRoutingService,
  );
  const sprNo = dataset.sprs[0]?.recordNo ?? "";

  it("adds the approver in the shape of Business Central's Approval User Setup", async () => {
    const spr = await service.spr(sprNo, "APPROVER");
    expect(sprDetailSchema.safeParse(spr).success).toBe(true);
    // As Spectra said on 5 Nov: no limits, and nobody standing in.
    expect(spr.approver.setup).toMatchObject({
      unlimitedPurchaseApproval: true,
      unlimitedSalesApproval: true,
      substituteUserId: null,
    });
    expect(spr.substituteName).toBeNull();
  });

  it("says when an undecided SPR is due, from its open task", async () => {
    const task = (await model.tasksFor("APPROVER")).find(
      (open) => open.kind === "APPROVE_SPR" && open.ref,
    );
    const spr = await service.spr(task?.ref?.recordNo ?? "", "APPROVER");
    expect(spr.decision).toBeNull();
    expect(spr.due).toEqual({ dueAt: task?.dueAt, overdue: task?.overdue });
  });

  it("answers every SPR in the contract's shape, masked or not", async () => {
    for (const row of dataset.sprs) {
      for (const viewer of ["APPROVER", "SUPPORT"] as const) {
        expect(
          sprDetailSchema.safeParse(await service.spr(row.recordNo, viewer))
            .success,
          `${row.recordNo} ${viewer}`,
        ).toBe(true);
      }
    }
  });

  it("masks the cost and the amount for the role asking, and shows the SPR's own to a role that sees costs (#382)", async () => {
    const plain = await model.sprByRecordNo(sprNo);
    expect(plain).not.toBeNull();
    const shown = await service.spr(sprNo, "PRODUCT_MANAGER");
    expect(shown.unitCost).toMatchObject({
      masked: false,
      value: plain?.unitCost,
    });
    expect(shown.amount).toMatchObject({ masked: false, value: plain?.amount });
    // Support reads SPRs and sees selling prices, but not what Spectra pays.
    const hidden = await service.spr(sprNo, "SUPPORT");
    for (const field of [hidden.unitCost, hidden.amount]) {
      expect(field).toMatchObject({
        masked: true,
        value: null,
        reason: "price",
      });
    }
  });

  it("puts overdue tasks first, then high priority", async () => {
    const page = await service.tasks(
      "LOGISTICS",
      { page: 1, pageSize: 25 },
      "LOGISTICS",
    );
    expect(page.items[0]?.overdue).toBe(true);
    const overdue = page.items.filter((t) => t.overdue);
    expect(page.items.slice(0, overdue.length)).toEqual(overdue);
  });

  it("pages, and filters by kind, priority and overdue, on the server", async () => {
    const all = await service.tasks(
      "FINANCE",
      { page: 1, pageSize: 5 },
      "FINANCE",
    );
    expect(all.items).toHaveLength(5);
    expect(all.meta.total).toBe(
      dataset.tasks.filter((t) => t.assigneeRole === "FINANCE").length,
    );
    const second = await service.tasks(
      "FINANCE",
      { page: 2, pageSize: 5 },
      "FINANCE",
    );
    expect(second.items[0]?.id).not.toBe(all.items[0]?.id);

    const high = await service.tasks(
      "FINANCE",
      {
        page: 1,
        pageSize: 25,
        priority: "high",
      },
      "FINANCE",
    );
    expect(high.items.every((t) => t.priority === "high")).toBe(true);
    expect(high.meta.total).toBeGreaterThan(0);

    const late = await service.tasks(
      "FINANCE",
      {
        page: 1,
        pageSize: 25,
        overdue: "true",
      },
      "FINANCE",
    );
    expect(late.items.every((t) => t.overdue)).toBe(true);

    const kind = await service.tasks(
      "FINANCE",
      {
        page: 1,
        pageSize: 25,
        kind: "PACK_ORDER",
      },
      "FINANCE",
    );
    expect(kind.meta.total).toBe(0);
  });

  it("refuses an unknown SPR or order", async () => {
    await expect(
      service.spr("SPR-20261102-9999", "APPROVER"),
    ).rejects.toThrow();
    await expect(service.flow("SO-9999", "FINANCE")).rejects.toThrow();
  });
});
