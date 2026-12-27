import type { Role } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import { expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// Home: what a person sees first on a laptop and on a phone, and the whole page
// of each role. The windows of the whole page are tall, because the page
// scrolls in a panel of its own.

async function openHome(page: Page, role: Role) {
  await signInAs(page, role);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

const desktop: { role: Role; name: string }[] = [
  { role: "SUPPORT", name: "support" },
  { role: "PRODUCT_MANAGER", name: "product-manager" },
  { role: "APPROVER", name: "approver" },
  { role: "WAREHOUSE", name: "warehouse" },
  { role: "FINANCE", name: "finance" },
  { role: "SYSTEM_ADMIN", name: "admin" },
  { role: "MANAGEMENT", name: "management" },
];

test.describe("the first view on a laptop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Support", async ({ page, picture }) => {
    await openHome(page, "SUPPORT");
    await picture("home-support-1440");
  });
});

test.describe("the whole page", () => {
  test.use({ viewport: { width: 1440, height: 1700 } });

  for (const { role, name } of desktop) {
    test(name, async ({ page, picture }) => {
      await openHome(page, role);
      await picture(`home-${name}-whole`);
    });
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the first view", async ({ page, picture }) => {
    await openHome(page, "SUPPORT");
    await picture("home-support-390");
  });
});

test.describe("on a phone, the whole page", () => {
  test.use({ viewport: { width: 390, height: 2300 }, hasTouch: true });

  for (const { role, name } of [
    { role: "SUPPORT", name: "support" },
    { role: "APPROVER", name: "approver" },
  ] as const) {
    test(name, async ({ page, picture }) => {
      await openHome(page, role);
      await picture(`home-${name}-390-whole`);
    });
  }
});

test.describe("a task finished on Home", () => {
  test.use({ viewport: { width: 1440, height: 1100 } });

  test("Warehouse", async ({ page, picture }) => {
    await openHome(page, "WAREHOUSE");
    await page.locator("button[data-task-action]").first().click();
    const undo = page.getByRole("button", { name: "Undo" });
    await expect(undo).toBeVisible();
    await untilQuiet(page);
    await picture("home-warehouse-done");
    // The other theme starts from the same tasks.
    await undo.click();
    await expect(undo).toBeHidden();
  });
});
