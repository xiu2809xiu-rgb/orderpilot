import type { Page } from "@playwright/test";
import {
  expect,
  signInAs,
  storeNewDraft,
  submitNewOrder,
  untilQuiet,
} from "../src/index.js";
import { test } from "../src/picture.js";

// Orders: the list as it opens, the filters open and in force, and the side
// panel of one order in each state a person meets: late, a difference found,
// waiting, short of stock, finished, and an order entered here.

async function openList(
  page: Page,
  query = "",
  role: "SUPPORT" | "WAREHOUSE" = "SUPPORT",
) {
  await signInAs(page, role);
  await page.goto(`/orders${query}`);
  await expect(page.locator("main tbody tr").first()).toBeVisible();
  await untilQuiet(page);
}

/** Quick look, from the row's own menu, opens the panel at every width: a phone folds the row's cells. */
async function openPanel(page: Page, which: "first" | "last" = "first") {
  const rows = page.locator("main tbody tr");
  const row = which === "first" ? rows.first() : rows.last();
  await row.scrollIntoViewIfNeeded();
  await row.getByRole("button", { name: /^Actions for / }).click();
  await page.getByRole("menuitem", { name: "Quick look" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await untilQuiet(page);
}

const SIZES = [
  { size: "1440", use: { viewport: { width: 1440, height: 900 } } },
  { size: "1366", use: { viewport: { width: 1366, height: 768 } } },
  {
    size: "390",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
];

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    test("the list", async ({ page, picture }) => {
      await openList(page);
      await picture(`orders-list-${size}`);
    });

    test("the list with filters in force", async ({ page, picture }) => {
      await openList(page, "?status=sample-awaiting-payment&overdue=true");
      await picture(`orders-list-filtered-${size}`);
    });

    test("the filters", async ({ page, picture }) => {
      await openList(page);
      await page
        .getByRole("button", { name: /^(More filters|Filters)/ })
        .first()
        .click();
      await untilQuiet(page);
      // Away from the chip that has come under it.
      await page.mouse.move(1, 1);
      await picture(`orders-filters-${size}`);
      await page.getByRole("combobox", { name: "Customer" }).click();
      await expect(page.getByRole("option").first()).toBeVisible();
      await picture(`orders-filters-customers-${size}`);
    });

    test("a late order, and one of its steps", async ({ page, picture }) => {
      await openList(page);
      await openPanel(page);
      await picture(`orders-panel-late-${size}`);
      await page.getByRole("tab", { name: /^Step 4 of 9/ }).click();
      await picture(`orders-panel-step-${size}`);
    });
  });
}

test.describe("the panel in its other states", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const { name, status, row } of [
    { name: "differs", status: "sample-packing-list-mismatch", row: "first" },
    { name: "waiting", status: "sample-awaiting-payment", row: "last" },
    { name: "short", status: "sample-short-stock", row: "first" },
    { name: "closed", status: "sample-closed", row: "first" },
  ] as const) {
    test(name, async ({ page, picture }) => {
      await openList(page, `?status=${status}`);
      await openPanel(page, row);
      await picture(`orders-panel-${name}-1440`);
    });
  }

  test("a role that may not see values", async ({ page, picture }) => {
    await openList(page, "", "WAREHOUSE");
    await openPanel(page);
    await picture("orders-panel-masked-1440");
  });

  test("a list sorted by a column it does not show", async ({
    page,
    picture,
  }) => {
    await openList(page, "?overdue=true&sort=shipmentDate&dir=asc");
    await picture("orders-list-sorted-1440");
  });

  test("the filters with everything open", async ({ page, picture }) => {
    await page.setViewportSize({ width: 1440, height: 2100 });
    await openList(page, "?overdue=true&sort=shipmentDate&dir=asc");
    await page.getByRole("button", { name: /^Filters/ }).click();
    const panel = page.getByRole("dialog");
    for (const words of ["More filters", "Columns", "Saved views"]) {
      await panel.getByText(words, { exact: true }).click();
    }
    await picture("orders-filters-open-1440", panel);
  });

  // Last, because an order entered here changes the counts of the lists above.
  test("an order entered here", async ({ page, picture }) => {
    const inFlow = await submitNewOrder();
    const draft = await storeNewDraft();
    for (const { name, orderNo } of [
      { name: "entered", orderNo: inFlow },
      { name: "draft", orderNo: draft.orderNo },
    ]) {
      await openList(page, `?source=stored&q=${orderNo}`);
      await openPanel(page);
      await picture(`orders-panel-${name}-1440`);
    }
  });
});
