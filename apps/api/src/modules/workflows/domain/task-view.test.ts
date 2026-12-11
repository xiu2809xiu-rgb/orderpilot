import {
  handedTaskSchema,
  workflowTaskSchema,
  type UnmaskedHandedTask,
  type UnmaskedWorkflowTask,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { toHandedTaskView, toTaskView } from "./task-view.js";

// Synthetic: a made-up order and amounts.
const TASK: UnmaskedWorkflowTask = {
  id: "0194f3a0-0000-7000-8000-000000000101",
  kind: "CONFIRM_PAYMENT",
  title: "Confirm the prepayment",
  assigneeRole: "FINANCE",
  orderNo: "SO-20261101-0024",
  ref: null,
  status: "OPEN",
  createdAt: "2026-11-01T08:00:00.000Z",
  dueAt: "2026-11-03T08:00:00.000Z",
  overdue: false,
  customerName: "Synthetic Harbour Traders",
  amount: "8600.36",
  currencyCode: "USD",
  expectedPayment: {
    paymentType: "prepayment",
    amount: "2580.11",
    currencyCode: "USD",
  },
};

describe("a task's money, as a role may see it (#275)", () => {
  it("hides the amount and the payment from Warehouse, with the reason, and sends no figure", () => {
    const view = toTaskView(TASK, "WAREHOUSE");
    expect(view.amount).toMatchObject({
      masked: true,
      value: null,
      reason: "price",
    });
    expect(view.expectedPayment?.amount).toMatchObject({
      masked: true,
      value: null,
    });
    const text = JSON.stringify(view);
    expect(text).not.toContain("8600.36");
    expect(text).not.toContain("2580.11");
    expect(workflowTaskSchema.safeParse(view).success).toBe(true);
  });

  it("shows both figures to Finance, and keeps everything else as it was", () => {
    const view = toTaskView(TASK, "FINANCE");
    expect(view.amount).toMatchObject({ masked: false, value: "8600.36" });
    expect(view.expectedPayment).toMatchObject({
      paymentType: "prepayment",
      currencyCode: "USD",
      amount: { masked: false, value: "2580.11" },
    });
    // With the plain figures put back, it is the task as it was.
    expect({
      ...view,
      amount: TASK.amount,
      expectedPayment: TASK.expectedPayment,
    }).toEqual(TASK);
  });

  it("sends no amount for a task that has none", () => {
    const plain: UnmaskedWorkflowTask = { ...TASK };
    delete plain.amount;
    delete plain.expectedPayment;
    const view = toTaskView(plain, "WAREHOUSE");
    expect(view).not.toHaveProperty("amount");
    expect(view).not.toHaveProperty("expectedPayment");
  });

  it("masks a handed-over task the same way, and keeps why it was handed over", () => {
    // An SPR waits for no payment.
    const handed: UnmaskedHandedTask = {
      ...TASK,
      kind: "APPROVE_SPR",
      handedOver: { reason: "escalated", fromName: "Rachel Goh", canAct: true },
    };
    delete handed.expectedPayment;
    const view = toHandedTaskView(handed, "LOGISTICS");
    expect(view.amount?.masked).toBe(true);
    expect(view.handedOver).toEqual(handed.handedOver);
    expect(handedTaskSchema.safeParse(view).success).toBe(true);
  });
});
