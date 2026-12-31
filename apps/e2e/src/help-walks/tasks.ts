import { expect } from "../fixtures.js";
import type { HelpWalk, HelpWalker } from "../help-walker.js";
import { coverNewOrder, submitNewOrder } from "../orders.js";
import { heldOrder } from "./made.js";

const ACTIONS =
  "apps/web/src/features/directions/screens/order/OrderPage.action.test.tsx";

/** Opens My tasks, and the order of the first task of this name. */
async function firstTask(w: HelpWalker, task: string): Promise<void> {
  await w.menu("My tasks");
  await w.see(task);
  await w.press("Open order", { inside: w.row(task) });
}

/** Opens My tasks, and the first request to buy something. */
async function firstSpr(w: HelpWalker): Promise<void> {
  await w.menu("My tasks");
  await w.press("Review");
  await w.see("The request", "Why this SPR");
}

const coveredOrder = (w: HelpWalker) =>
  w.made("a covered order", coverNewOrder);

export const TASK_WALKS = {
  "my-tasks": {
    as: "FINANCE",
    async go(w) {
      await w.menu("Home");
      await w.see("Now", "Next");
      await w.menu("My tasks");
      await w.see("Overdue only", "Samples");
    },
  },
  reminders: {
    as: "FINANCE",
    async go(w) {
      await w.page.getByRole("button", { name: /^Notifications/ }).click();
      await w.press("Open Reminders");
      await w.see("Sent to you");
    },
    elsewhere: {
      "apps/web/src/app/shell/Notifications.test.tsx": ["See all"],
    },
  },
  "team-tasks": {
    as: "APPROVER",
    async go(w) {
      await w.menu("Orders");
      await w.seeIn({ begins: true }, "Held at");
      await w.menu("My tasks");
      await w.see("Show the inbox of");
    },
  },
  "stock-check": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      const orderNo = await submitNewOrder();
      await w.menu("My tasks");
      await w.see("Check the stock");
      await w.press("Open order", { inside: w.row(orderNo) });
      await w.see(
        "Ordered",
        "Available",
        "Yes, it covers the order",
        "No, the stock is short",
      );
    },
  },
  "ask-revised-po": {
    as: "SUPPORT",
    async go(w) {
      const orderNo = await heldOrder(w);
      await w.menu("Home");
      await w.menu("My tasks");
      await w.press("Ask for a revised PO", { inside: w.row(orderNo) });
      await w.see("Draft with AI");
      await w.press("Write it myself");
      await w.press("Save");
      await w.see("Send", "Edit", "Mark as asked");
      await w.press("Ask for a revised PO");
      await w.see("Send");
    },
  },
  "pi-sent": {
    as: "SUPPORT",
    async go(w) {
      await w.menu("Home");
      await w.menu("My tasks");
      const orderNo = await coveredOrder(w);
      await w.page.goto(`/orders/${orderNo}`);
      // The invoice gets its number with this step, and only then can it be issued again.
      const [answer] = await Promise.all([
        w.page.waitForResponse((one) => one.url().endsWith("/complete")),
        w.press("Mark PI as sent"),
      ]);
      expect(answer.ok()).toBe(true);
    },
  },
  "reissue-pi": {
    as: "SUPPORT",
    async go(w) {
      await w.order("SO-0051");
      await w.see("All steps");
      await w.order(await coveredOrder(w));
      await w.press("See its steps");
      await w.press("Reverse and reissue");
      await w.see("Why it is reversed");
      await w.seeIn({ begins: true }, "Hold to send issue");
    },
  },
  "raise-spr": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      await firstSpr(w);
      await w.see("Raise the SPR");
    },
  },
  "decide-spr": {
    as: "APPROVER",
    async go(w) {
      await firstSpr(w);
      await w.see("Comment", "Approve", "Reject");
    },
  },
  "vendor-po": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      await w.menu("Home");
      await w.menu("Orders");
    },
    elsewhere: { [ACTIONS]: ["Mark as placed"] },
  },
  "confirm-payment": {
    as: "FINANCE",
    async go(w) {
      await w.menu("My tasks");
      await w.press("Enter payment details");
      await w.see(
        "Payment type",
        "Amount (USD)",
        "Bank reference",
        "Paid on",
        "Confirm payment",
      );
    },
  },
  "pay-vendor": { as: "FINANCE" },
  "pack-order": {
    as: "WAREHOUSE",
    async go(w) {
      await w.menu("Home");
      await firstTask(w, "Pack the order");
      await w.see("Mark as packed");
    },
  },
  "count-cartons": {
    as: "WAREHOUSE",
    async go(w) {
      await w.menu("My tasks");
      await w.see("Samples");
      await firstTask(w, "Recount the cartons");
      await w.see("Mark as counted");
    },
  },
  "make-papers": { as: "WAREHOUSE" },
  "shipping-documents": {
    as: "LOGISTICS",
    async go(w) {
      await w.menu("My tasks");
      await w.see("Samples");
      await firstTask(w, "Add the shipping documents");
      await w.see("Mark documents as added");
    },
  },
} satisfies Partial<Record<string, HelpWalk>>;
