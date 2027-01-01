import { sprListSchema, type Role, type SprRow } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import { callAs, expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// The list of SPRs (#155) as each role that may read it opens it, what waits for
// the approver while the demo has samples only, and the two pages beside it: the
// SPR's own, and the item's with its SPRs open.

const READERS = [
  ["PRODUCT_MANAGER", "product-manager"],
  ["APPROVER", "approver"],
  ["SUPPORT", "support"],
  ["MANAGEMENT", "management"],
  ["AUDITOR", "auditor"],
] as const satisfies readonly (readonly [Role, string])[];

async function openAs(page: Page, role: Role, path: string): Promise<void> {
  await signInAs(page, role);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

/** The first SPR of the list that stands there. */
async function firstAt(state: SprRow["state"]): Promise<SprRow> {
  const { body } = await callAs(
    "PRODUCT_MANAGER",
    "GET",
    `/sprs?state=${state}`,
  );
  const [first] = sprListSchema.parse(body).data;
  if (!first) throw new Error(`no SPR is ${state} on this stack`);
  return first;
}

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
      test(`the list as the ${name} opens it`, async ({ page, picture }) => {
        await openAs(page, role, "/sprs");
        await expect(page.locator("main tbody tr").first()).toBeVisible();
        await picture(`sprs-list-${name}-${size}`);
      });
    }

    test("what waits for the approver", async ({ page, picture }) => {
      await openAs(page, "APPROVER", "/sprs?state=with-approvers");
      await expect(page.locator("main tbody tr").first()).toBeVisible();
      await picture(`sprs-waiting-approver-${size}`);
    });

    test("the filters under More", async ({ page, picture }) => {
      await openAs(page, "PRODUCT_MANAGER", "/sprs");
      // A phone keeps all the filters behind one button.
      const all = page.getByRole("button", { name: /^Filters/ });
      if (await all.isVisible()) await all.click();
      await page.getByRole("button", { name: /^More filters/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await picture(`sprs-more-filters-${size}`);
    });

    test("why an amount is hidden", async ({ page, picture }) => {
      await openAs(page, "SUPPORT", "/sprs");
      const why = page.getByRole("button", { name: "Why is Amount hidden?" });
      // On a phone the amounts wait behind Columns.
      if (!(await why.isVisible())) {
        await page.getByRole("button", { name: "Columns" }).click();
        await page.getByRole("checkbox", { name: "Amount" }).click();
        await picture(`sprs-columns-${size}`);
        await page.keyboard.press("Escape");
      }
      await why.click();
      await picture(`sprs-hidden-${size}`);
    });

    test("a search that finds none", async ({ page, picture }) => {
      await openAs(page, "PRODUCT_MANAGER", "/sprs?search=XQ-77310055");
      await expect(page.getByText("No results match")).toBeVisible();
      await picture(`sprs-no-match-${size}`);
    });

    test("the page of an SPR that waits", async ({ page, picture }) => {
      const { recordNo } = await firstAt("with-approvers");
      await openAs(page, "APPROVER", `/sprs/${recordNo}`);
      await picture(`sprs-one-${size}`);
      // Farther down, and its table is wider than a phone.
      await page
        .getByRole("region", { name: "Fields, scrollable table" })
        .scrollIntoViewIfNeeded();
      await picture(`sprs-one-fields-${size}`);
    });

    test("an item's page with its SPRs open", async ({ page, picture }) => {
      const { item } = await firstAt("ordered");
      await openAs(page, "PRODUCT_MANAGER", `/master-data/items/${item.no}`);
      const fold = page.getByText(/^\d+ SPRs?$/);
      await fold.click();
      await fold.scrollIntoViewIfNeeded();
      await picture(`sprs-item-${size}`);
    });
  });
}
