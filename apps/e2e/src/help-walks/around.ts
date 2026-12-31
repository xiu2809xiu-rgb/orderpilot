import type { HelpWalk, HelpWalker } from "../help-walker.js";

const E2E = "apps/e2e/tests";
const SETTINGS = "apps/web/src/app/pages/settings";

/** The filters of Orders, which stand in a panel of their own. */
async function orderFilters(w: HelpWalker): Promise<void> {
  await w.menu("Orders");
  await w.press("Filters");
}

export const AROUND_WALKS = {
  "what-for": {
    as: "LOGISTICS",
    async go(w) {
      await w.menu("Home");
      await w.see("Demo role");
    },
  },
  "switch-role": { as: "LOGISTICS", go: (w) => w.press("Demo role") },
  "filter-list": {
    as: "LOGISTICS",
    async go(w) {
      await orderFilters(w);
      await w.press("Past due", { inside: w.dialog });
      await w.see("Clear filters");
      await w.page.keyboard.press("Escape");
      await w.menu("Customers");
      await w.page.locator("[data-quick-search]").fill("a");
      await w.see("Clear all");
    },
  },
  "choose-columns": {
    as: "LOGISTICS",
    async go(w) {
      await orderFilters(w);
      await w.press("Columns", { inside: w.dialog });
      await w.see("Reset columns");
      await w.page.keyboard.press("Escape");
      await w.menu("Customers");
      await w.press("Columns");
      await w.see("Reset columns");
    },
  },
  "saved-views": {
    as: "LOGISTICS",
    async go(w) {
      await orderFilters(w);
      await w.press("Saved views", { inside: w.dialog });
      await w.see("Save current view");
      await w.page.keyboard.press("Escape");
      await w.menu("Customers");
      await w.press("Saved views");
      await w.see("Save current view");
    },
  },
  "export-list": {
    as: "LOGISTICS",
    async go(w) {
      for (const list of ["Orders", "Customers", "Vendors", "Items"]) {
        await w.menu(list);
        await w.press("More");
        await w.see("Export as CSV", "Export as Excel", "Print");
        await w.page.keyboard.press("Escape");
      }
      await w.menu("Orders");
      await w.page.locator("main tbody").getByRole("checkbox").first().click();
      await w.see("Export", "Print");
    },
  },
  "open-records": { as: "LOGISTICS" },
  undo: {
    as: "LOGISTICS",
    elsewhere: { [`${E2E}/home-timeline.spec.ts`]: ["Undo"] },
  },
  "side-menu": {
    as: "LOGISTICS",
    async go(w) {
      await w.settings("Appearance");
      await w.see("Side menu");
    },
  },
  shortcuts: { as: "LOGISTICS", go: (w) => w.settings("Keyboard shortcuts") },
  "phone-tablet": { as: "LOGISTICS" },
  language: { as: "LOGISTICS" },
  "cannot-save": {
    as: "PRODUCT_MANAGER",
    async go(w) {
      await w.menu("Orders");
      await w.press("New order");
      await w.see("Customer PO number", "Save");
    },
  },
  "text-size": { as: "WAREHOUSE" },
  "error-help": {
    as: "LOGISTICS",
    elsewhere: {
      [`${E2E}/document-review-states.spec.ts`]: ["Try again"],
      "apps/web/src/app/pages/UnreachablePage.test.tsx": ["Trace ID"],
    },
  },
  "not-done": { as: "LOGISTICS" },
  "demo-reset": { as: "LOGISTICS" },
  settings: {
    as: "LOGISTICS",
    async go(w) {
      await w.settings("Account");
      await w.see("Appearance");
    },
  },
  picture: {
    as: "LOGISTICS",
    async go(w) {
      await w.settings("Account");
      await w.see("Choose a picture");
    },
    elsewhere: {
      [`${E2E}/profile-pictures.spec.ts`]: ["Send for review"],
      [`${SETTINGS}/PictureEditor.test.tsx`]: [
        "Choose another",
        "Remove picture",
      ],
    },
  },
  availability: {
    as: "LOGISTICS",
    async go(w) {
      await w.page
        .getByRole("button", { name: /^Your availability: / })
        .first()
        .click();
      await w.see("Available", "Focusing", "Do not disturb");
    },
  },
  theme: {
    as: "LOGISTICS",
    async go(w) {
      await w.settings("Appearance");
      await w.see("Match my device");
    },
  },
  "two-step-on": {
    // Not Logistics or Finance: another test turns theirs on for a while.
    as: "WAREHOUSE",
    async go(w) {
      await w.settings("Account");
      await w.see("Two-step verification", "Turn on");
    },
    elsewhere: {
      [`${E2E}/two-step.spec.ts`]: ["I have saved these codes", "Done"],
    },
  },
  "two-step-off": {
    as: "LOGISTICS",
    async go(w) {
      await w.settings("Account");
      await w.see("Two-step verification");
    },
    elsewhere: {
      [`${E2E}/two-step.spec.ts`]: ["Turn off", "Use a recovery code instead"],
    },
  },
  "recovery-codes": {
    as: "LOGISTICS",
    go: (w) => w.settings("Account"),
    elsewhere: {
      [`${E2E}/two-step.spec.ts`]: ["I have saved these codes", "Done"],
      [`${SETTINGS}/SignInCard.twoStep.test.tsx`]: ["New recovery codes"],
    },
  },
  "lost-phone": {
    as: "LOGISTICS",
    go: (w) => w.settings("Account"),
    elsewhere: {
      [`${E2E}/two-step.spec.ts`]: [
        "Sign in with email",
        "Use a recovery code instead",
      ],
      "apps/web/src/app/signin/SignInForm.twoStep.test.tsx": ["Verify"],
    },
  },
  "usage-data": {
    as: "LOGISTICS",
    async go(w) {
      await w.settings("Privacy");
      await w.see("Help improve OrderPilot");
    },
  },
  "my-access": {
    as: "SYSTEM_ADMIN",
    async go(w) {
      await w.settings("Account");
      await w.see("What you can do", "See what every role can do");
      await w.press("The full list");
    },
  },
  "change-details": { as: "LOGISTICS" },
  "sign-out": {
    as: "LOGISTICS",
    async go(w) {
      await w.page.getByRole("button", { name: "Account menu" }).click();
      await w.see("Sign out");
    },
  },
} satisfies Partial<Record<string, HelpWalk>>;
