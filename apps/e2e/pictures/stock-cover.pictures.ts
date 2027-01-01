import { itemListSchema, type ItemRow, type Role } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import { callAs, expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// How long an item's stock lasts (#156): the column of the list, sorted and
// filtered, and the first lines of an item's page in every state they can have,
// for roles that see all its figures and for roles that see no prices.

const READERS = [
  ["PRODUCT_MANAGER", "product-manager"],
  ["SUPPORT", "support"],
  ["WAREHOUSE", "warehouse"],
  ["FINANCE", "finance"],
  ["APPROVER", "approver"],
] as const satisfies readonly (readonly [Role, string])[];

async function openAs(page: Page, role: Role, path: string): Promise<void> {
  await signInAs(page, role);
  await page.goto(`/master-data/items${path}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

/** The first item of this question that is as the picture needs it. */
async function firstNo(
  query: string,
  is: (item: ItemRow) => boolean = () => true,
): Promise<string> {
  const { body } = await callAs(
    "PRODUCT_MANAGER",
    "GET",
    `/master-data/items?pageSize=200&${query}`,
  );
  const found = itemListSchema.parse(body).data.find(is);
  if (!found) throw new Error(`no item for ${query}`);
  return found.no;
}

const onOrder = ({ qtyOnPurchOrder }: ItemRow) => Number(qtyOnPurchOrder) > 0;
const allNeeded = ({ qtyOnSalesOrder, inventory }: ItemRow) =>
  Number(qtyOnSalesOrder) >= Number(inventory);
const inStock = ({ availability }: ItemRow) => availability === "ok";

/** Each state of an item's page, and the item that is in it on this stack. */
const STATES: readonly (readonly [string, () => Promise<string>])[] = [
  [
    "lasts",
    () => firstNo("cover=1-to-3", (item) => onOrder(item) && inStock(item)),
  ],
  [
    "all-needed",
    () => firstNo("", (i) => allNeeded(i) && i.cover.state === "lasts"),
  ],
  ["short", () => firstNo("availability=short")],
  ["low", () => firstNo("availability=low")],
  ["none-left", () => firstNo("sort=monthsOfCover&direction=asc")],
  [
    "no-sales",
    () => firstNo("cover=unknown", (i) => i.cover.state === "unsold"),
  ],
  ["new", () => firstNo("cover=unknown", (i) => i.cover.state === "new")],
];

const SIZES = [
  { size: "1440", use: { viewport: { width: 1440, height: 900 } } },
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

    for (const [role, name] of READERS) {
      test(`the list and an item as the ${name} opens them`, async ({
        page,
        picture,
      }) => {
        await openAs(page, role, "?sort=monthsOfCover&direction=asc");
        await expect(page.locator("main tbody tr").first()).toBeVisible();
        await picture(`cover-list-${name}-${size}`);
        const lasts = await firstNo("cover=1-to-3", onOrder);
        await page.goto(`/master-data/items/${lasts}`);
        await expect(page.locator(".rec-lead-big")).toBeVisible();
        await untilQuiet(page);
        await picture(`cover-item-${name}-${size}`);
      });
    }

    test("the list as it opens, and as a filter leaves it", async ({
      page,
      picture,
    }) => {
      await openAs(page, "PRODUCT_MANAGER", "");
      await picture(`cover-list-opens-${size}`);
      // A phone keeps all the filters behind one button.
      const all = page.getByRole("button", { name: /^Filters/ });
      if (await all.isVisible()) await all.click();
      await page.getByRole("button", { name: /^More filters/ }).click();
      const months = page.getByRole("combobox", { name: "Months of stock" });
      await months.click();
      await expect(page.getByRole("option").first()).toBeVisible();
      await untilQuiet(page);
      await picture(`cover-list-filters-${size}`);
      await openAs(page, "PRODUCT_MANAGER", "?cover=unknown");
      await picture(`cover-list-unknown-${size}`);
      await page.getByRole("button", { name: /^Columns/ }).click();
      await untilQuiet(page);
      await picture(`cover-list-columns-${size}`);
    });

    for (const [state, find] of STATES) {
      test(`an item's page: ${state}`, async ({ page, picture }) => {
        await openAs(page, "PRODUCT_MANAGER", `/${await find()}`);
        await picture(`cover-${state}-${size}`);
      });
    }

    test("an item's page when its sales could not be read", async ({
      page,
      picture,
    }) => {
      const no = await firstNo("cover=1-to-3", onOrder);
      await page.route(`**/api/v1/master-data/items/${no}`, async (route) => {
        const response = await route.fetch();
        const body = (await response.json()) as { data: object };
        await route.fulfill({
          response,
          json: {
            data: {
              ...body.data,
              cover: {
                state: "unread",
                monthsOfCover: null,
                sold3m: null,
                runRate3m: null,
                runsOutOn: null,
                firstSoldIn: null,
              },
            },
          },
        });
      });
      await openAs(page, "PRODUCT_MANAGER", `/${no}`);
      await picture(`cover-unread-${size}`);
    });

    test("the folds of an item's page, opened", async ({ page, picture }) => {
      await openAs(
        page,
        "PRODUCT_MANAGER",
        `/${await firstNo("availability=short")}`,
      );
      const fold = page.locator("main summary", {
        hasText: "How Available adds up",
      });
      await fold.click();
      await fold.scrollIntoViewIfNeeded();
      await untilQuiet(page);
      await page.mouse.move(1, 1);
      await picture(`cover-adds-up-${size}`);
    });
  });
}
