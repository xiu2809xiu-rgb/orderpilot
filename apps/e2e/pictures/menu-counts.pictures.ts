import type { Role } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import { expect, signInAs, submitNewOrder, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// The counts of stored records (#703): the menu, Home, My tasks, Reminders,
// Exceptions, Orders and the bell, with the demo's samples named apart. Two
// orders are submitted first, so the Product manager has stock to check.

const LAPTOP = { width: 1536, height: 730 };

async function openAs(page: Page, role: Role, path: string) {
  await signInAs(page, role);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

test.beforeAll(async () => {
  await submitNewOrder();
  await submitNewOrder();
});

for (const { name, role, path, viewport } of [
  { name: "home-support", role: "SUPPORT", path: "/", viewport: LAPTOP },
  {
    name: "home-product-manager",
    role: "PRODUCT_MANAGER",
    path: "/",
    viewport: { width: 1536, height: 1900 },
  },
  {
    name: "my-tasks-product-manager",
    role: "PRODUCT_MANAGER",
    path: "/workflows",
    viewport: { width: 1536, height: 1100 },
  },
  {
    name: "my-tasks-support",
    role: "SUPPORT",
    path: "/workflows",
    viewport: LAPTOP,
  },
  {
    name: "reminders-support",
    role: "SUPPORT",
    path: "/workflows/reminders",
    viewport: LAPTOP,
  },
  {
    name: "exceptions-support",
    role: "SUPPORT",
    path: "/exceptions",
    viewport: LAPTOP,
  },
  {
    name: "orders-support",
    role: "SUPPORT",
    path: "/orders",
    viewport: LAPTOP,
  },
] as const) {
  test.describe(name, () => {
    test.use({ viewport });

    test("the page", async ({ page, picture }) => {
      await openAs(page, role, path);
      await picture(`counts-${name}-1536`);
    });
  });
}

test.describe("the bell", () => {
  test.use({ viewport: LAPTOP });

  test("with only samples to be reminded of", async ({ page, picture }) => {
    await openAs(page, "SUPPORT", "/orders");
    await page.getByRole("button", { name: /^Notifications/ }).click();
    await expect(
      page.getByRole("link", { name: "Open Reminders" }),
    ).toBeVisible();
    await picture("counts-bell-support-1536");
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  for (const { name, role, path } of [
    { name: "home-product-manager", role: "PRODUCT_MANAGER", path: "/" },
    {
      name: "my-tasks-product-manager",
      role: "PRODUCT_MANAGER",
      path: "/workflows",
    },
    { name: "exceptions-support", role: "SUPPORT", path: "/exceptions" },
  ] as const) {
    test(name, async ({ page, picture }) => {
      await openAs(page, role, path);
      await picture(`counts-${name}-390`);
    });
  }
});
