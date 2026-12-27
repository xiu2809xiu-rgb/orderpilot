import type { Page } from "@playwright/test";
import { callAs, expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// The records people look up: customers, vendors and items. Each list as it
// opens, and the page of one record in the states a person meets: something is
// late, nothing is, and a role that may not see the amounts.

type Role = Parameters<typeof signInAs>[1];

async function openPage(page: Page, role: Role, path: string) {
  await signInAs(page, role);
  await page.goto(`/master-data/${path}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

/** The number of the first row of a list that is as the picture needs it, since the sample dates move with the day. */
async function firstNo(
  list: "customers" | "vendors" | "items",
  wanted: (row: Record<string, unknown>) => boolean,
): Promise<string> {
  const { body } = await callAs(
    "PRODUCT_MANAGER",
    "GET",
    `/master-data/${list}?pageSize=200`,
  );
  const rows = (body as { data: Record<string, unknown>[] }).data;
  const row = rows.find(wanted);
  if (!row) throw new Error(`None of the ${list} is as the picture needs it.`);
  return String(row.no);
}

const lateCustomer = () =>
  firstNo("customers", (row) => Number(row.overdueOrders) > 0);
const quietCustomer = () =>
  firstNo(
    "customers",
    (row) => row.overdueOrders === 0 && Number(row.openOrders) > 1,
  );
const lateVendor = () =>
  firstNo("vendors", (row) => Number(row.overduePurchaseOrders) > 0);
const quietVendor = () =>
  firstNo(
    "vendors",
    (row) =>
      row.overduePurchaseOrders === 0 && Number(row.openPurchaseOrders) > 1,
  );
const shortItem = () => firstNo("items", (row) => row.availability === "short");
const lowItem = () => firstNo("items", (row) => row.availability === "low");
const itemInStock = () => firstNo("items", (row) => row.availability === "ok");

const SIZES = [
  { size: "1440", use: { viewport: { width: 1440, height: 1100 } } },
  {
    size: "390",
    use: {
      viewport: { width: 390, height: 1100 },
      hasTouch: true,
      isMobile: true,
    },
  },
];

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    for (const list of ["customers", "vendors", "items"]) {
      test(`the list of ${list}`, async ({ page, picture }) => {
        await openPage(page, "PRODUCT_MANAGER", list);
        await expect(page.locator("main tbody tr").first()).toBeVisible();
        await picture(`records-${list}-${size}`);
      });
    }

    // Support reads the amounts and may start an order, so the page has all it can have.
    test("a customer with a late order", async ({ page, picture }) => {
      await openPage(page, "SUPPORT", `customers/${await lateCustomer()}`);
      await picture(`records-customer-late-${size}`);
    });

    test("a vendor with a late delivery", async ({ page, picture }) => {
      await openPage(page, "FINANCE", `vendors/${await lateVendor()}`);
      await picture(`records-vendor-${size}`);
    });

    test("an item that is short", async ({ page, picture }) => {
      await openPage(page, "PRODUCT_MANAGER", `items/${await shortItem()}`);
      await picture(`records-item-short-${size}`);
    });

    test("everything folded away, opened", async ({ page, picture }) => {
      await page.setViewportSize({
        width: use.viewport.width,
        height: size === "390" ? 3000 : 2400,
      });
      for (const [role, kind, no] of [
        ["SUPPORT", "customer", await lateCustomer()],
        ["FINANCE", "vendor", await lateVendor()],
        ["PRODUCT_MANAGER", "item", await shortItem()],
      ] as const) {
        await openPage(page, role, `${kind}s/${no}`);
        for (const fold of await page.locator("main details > summary").all()) {
          await fold.click();
        }
        await untilQuiet(page);
        await page.mouse.move(1, 1);
        await picture(`records-${kind}-open-${size}`);
      }
    });
  });
}

test.describe("the other states", () => {
  test.use({ viewport: { width: 1440, height: 1100 } });

  test("a customer with nothing late", async ({ page, picture }) => {
    await openPage(page, "SUPPORT", `customers/${await quietCustomer()}`);
    await picture("records-customer-quiet-1440");
  });

  test("a customer, for a role that may not see amounts", async ({
    page,
    picture,
  }) => {
    await openPage(page, "WAREHOUSE", `customers/${await lateCustomer()}`);
    await picture("records-customer-masked-1440");
  });

  test("a vendor with nothing late", async ({ page, picture }) => {
    await openPage(page, "PRODUCT_MANAGER", `vendors/${await quietVendor()}`);
    await picture("records-vendor-quiet-1440");
  });

  test("a vendor, for a role that may not see its bank", async ({
    page,
    picture,
  }) => {
    await openPage(page, "SUPPORT", `vendors/${await lateVendor()}`);
    await page.locator("main summary", { hasText: "Bank account" }).click();
    await page.mouse.move(1, 1);
    await picture("records-vendor-masked-1440");
  });

  test("an item that is low, and one with enough stock", async ({
    page,
    picture,
  }) => {
    await openPage(page, "PRODUCT_MANAGER", `items/${await lowItem()}`);
    await picture("records-item-low-1440");
    await openPage(page, "PRODUCT_MANAGER", `items/${await itemInStock()}`);
    await picture("records-item-1440");
  });

  test("the order that New order starts for a customer", async ({
    page,
    picture,
  }) => {
    await openPage(page, "SUPPORT", `customers/${await lateCustomer()}`);
    await page.getByRole("link", { name: /^New order/ }).click();
    await expect(page).toHaveURL(/\/orders\/new\?customer=/);
    await expect(page.getByRole("combobox").first()).toBeVisible();
    await untilQuiet(page);
    await page.mouse.move(1, 1);
    await picture("records-new-order-1440");
  });
});
