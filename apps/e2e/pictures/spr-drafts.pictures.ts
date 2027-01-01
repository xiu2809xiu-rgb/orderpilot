import { sprListSchema, type Role } from "@orderpilot/shared";
import type { Page } from "@playwright/test";
import {
  callAs,
  expect,
  signInAs,
  storeSprDraft,
  untilQuiet,
  voidSprDraft,
} from "../src/index.js";
import { test } from "../src/picture.js";

// The drafts of SPRs while only the API can write one (#155, ADR 0140): a draft
// and one that was given up, beside the samples in the list and on the item's
// page. And the permission to raise one, where a person reads what they can do
// and where an administrator sets it.

async function openAs(page: Page, role: Role, path: string): Promise<void> {
  await signInAs(page, role);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

/** An item with a sample SPR that is ordered. It gets a draft, and a second one that is given up. */
async function itemWithDrafts(): Promise<string> {
  const { body } = await callAs(
    "PRODUCT_MANAGER",
    "GET",
    "/sprs?state=ordered",
  );
  const [sample] = sprListSchema.parse(body).data;
  if (!sample) throw new Error("no SPR is ordered on this stack");
  const asked = { itemNo: sample.item.no, vendorNo: sample.vendor.no };
  await voidSprDraft(await storeSprDraft({ ...asked, quantity: "40" }));
  await storeSprDraft({
    ...asked,
    quantity: "25",
    reason: "Two months of stock are left, and the next delivery takes three.",
    needBy: "2027-03-15",
  });
  return sample.item.no;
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

    test("a draft and a void one in the list and on the item's page", async ({
      page,
      picture,
    }) => {
      const itemNo = await itemWithDrafts();
      await openAs(page, "PRODUCT_MANAGER", `/sprs?search=${itemNo}`);
      await expect(page.locator("main tbody tr").first()).toBeVisible();
      await picture(`spr-drafts-list-${size}`);

      await page.goto(`/master-data/items/${itemNo}`);
      const fold = page.getByText(/^\d+ SPRs?$/);
      await fold.click();
      await untilQuiet(page);
      await fold.scrollIntoViewIfNeeded();
      await picture(`spr-drafts-item-${size}`);
    });

    test("what the product manager can do", async ({ page, picture }) => {
      await openAs(page, "PRODUCT_MANAGER", "/settings?section=account");
      await page
        .getByText(/raise stock purchase requests/)
        .scrollIntoViewIfNeeded();
      await picture(`spr-drafts-access-${size}`);
    });

    test("the permission in the matrix", async ({ page, picture }) => {
      await openAs(page, "SYSTEM_ADMIN", "/governance");
      await page
        .getByRole("rowheader", { name: /^Raise a stock purchase requisition/ })
        .scrollIntoViewIfNeeded();
      await picture(`spr-drafts-matrix-${size}`);
    });
  });
}
