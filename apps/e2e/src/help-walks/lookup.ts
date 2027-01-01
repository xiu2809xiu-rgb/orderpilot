import { expect } from "../fixtures.js";
import type { HelpWalk, HelpWalker } from "../help-walker.js";

/** The first record of a list. */
const firstRecord = (w: HelpWalker) =>
  w.page.locator("main tbody").getByRole("link").first();

/** Types a question in the open panel and sends it. */
async function again(w: HelpWalker, question: string): Promise<void> {
  const field = w.dialog.getByRole("textbox", { name: "Ask Spark" });
  await field.fill(question);
  await field.press("Enter");
}

/** Opens Spark and asks it something. */
export async function ask(w: HelpWalker, question: string): Promise<void> {
  await w.press("Spark");
  await again(w, question);
}

export const LOOKUP_WALKS = {
  "find-record": {
    as: "APPROVER",
    async go(w) {
      await w.press("Search or jump to");
      await w.dialog.getByRole("combobox").fill("SO-0006");
      await w.dialog
        .getByRole("option", { name: /SO-0006/ })
        .first()
        .click();
      await expect(w.page).toHaveURL(/\/orders\/SO-0006/);
    },
  },
  "order-progress": {
    as: "APPROVER",
    async go(w) {
      await w.menu("Orders");
      await w.see("Stage");
      await w.seeIn({ begins: true }, "Held at");
    },
  },
  "late-orders": {
    as: "APPROVER",
    async go(w) {
      await w.menu("Orders");
      await w.press("Held up");
      await w.press("Filters");
      await w.press("Past due");
    },
  },
  "order-panel": {
    as: "APPROVER",
    async go(w) {
      await w.menu("Orders");
      const row = w.page.locator("main tbody tr").first();
      await row.getByRole("cell").nth(2).click();
      await w.press("Open order", { inside: w.dialog });
      await expect(w.page).toHaveURL(/\/orders\/SO-/);
    },
  },
  "spr-progress": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      await w.menu("SPRs");
      await w.see("Status");
      await firstRecord(w).click();
      await expect(w.page).toHaveURL(/\/sprs\/SPR-/);
    },
  },
  checks: {
    as: "APPROVER",
    async go(w) {
      await w.menu("Exceptions");
      await w.see("Discrepancy", "Fix by");
      await firstRecord(w).click();
      await w.tab("Checks");
    },
  },
  "item-stock": {
    as: "LOGISTICS",
    async go(w) {
      await w.menu("Items");
      await w.see("Search", "Available");
      await firstRecord(w).click();
      // What is on hand stands at the top, before anything is opened.
      await expect(w.page.locator(".rec-lead-note")).toHaveText(
        /^[\d,]+ on hand\b/,
      );
      await w.press("How Available adds up");
    },
  },
  "stock-lasts": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      await w.menu("Items");
      await w.press("Months of stock");
      // The sample has one item with none left, which is what runs out first.
      const top = w.page.locator("main tbody tr").first();
      await expect(top.getByRole("cell", { name: "0.0" })).toBeVisible();
      await firstRecord(w).click();
      await expect(w.page.locator(".rec-lead-big")).toHaveText("No stock left");
      await expect(
        w.page.getByText(/sold in the last three full months/),
      ).toBeVisible();
    },
  },
  "customer-credit": {
    as: "FINANCE",
    async go(w) {
      await w.menu("Customers");
      await w.see("Payment terms");
      await firstRecord(w).click();
      await w.see("Credit used");
    },
  },
  "vendor-orders": {
    as: "FINANCE",
    async go(w) {
      await w.menu("Vendors");
      await firstRecord(w).click();
      await w.see("Purchase orders");
      await w.press("Bank account");
    },
  },
  kpis: {
    as: "APPROVER",
    async go(w) {
      await w.menu("KPIs");
      await w.see("By hand today", "With OrderPilot");
      await w.press("Show as a table");
    },
  },
  "hidden-values": {
    as: "WAREHOUSE",
    async go(w) {
      await w.page.goto("/orders/SO-0006");
      await w.page
        .getByRole("button", { name: /hidden/i })
        .first()
        .click();
      await expect(w.page.getByRole("tooltip")).toBeVisible();
    },
  },
  "change-records": { as: "FINANCE" },
  "business-central": { as: "FINANCE" },
  words: {
    as: "LOGISTICS",
    async go(w) {
      await w.settings("Help and words");
      await w.see("What the words mean");
    },
  },
  "ask-spark": {
    as: "APPROVER",
    go: (w) => ask(w, "How many of I-0001 are available?"),
  },
  dictate: {
    as: "APPROVER",
    go: (w) => w.press("Spark"),
    elsewhere: {
      "apps/web/src/features/directions/spark/SparkDictation.test.tsx": [
        "Use the speech service",
        "Set up on this computer",
      ],
    },
  },
  "spark-conversations": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      await ask(w, "Where is order SO-0006?");
      await expect(w.named("Mock AI")).toBeVisible();
      await w.press("New conversation");
      await w.see("Recent");
    },
  },
  "spark-sources": {
    as: "FINANCE",
    async go(w) {
      await ask(w, "How many of I-0001 are available?");
      await w.see("Sources Spark looked at", "Mock AI");
      await again(w, "How do I export a list?");
      await w.see("From the help guide");
    },
  },
} satisfies Partial<Record<string, HelpWalk>>;
