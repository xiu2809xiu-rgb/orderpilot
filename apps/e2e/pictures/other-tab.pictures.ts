import type { Page } from "@playwright/test";
import {
  expect,
  signInAs,
  storeNewDraft,
  submitNewOrder,
  untilQuiet,
} from "../src/index.js";
import { test } from "../src/picture.js";

// What a tab says that has become somebody else's, because they signed in at
// another tab of the browser (#715): over one order's page after a press in
// it, and at Home, where every other page goes.

async function signInAtAnotherTab(page: Page, name: string): Promise<void> {
  const other = await page.context().newPage();
  await other.setViewportSize({ width: 1440, height: 900 });
  await other.goto("/");
  await other.getByRole("button", { name: "Demo role" }).click();
  await other.getByRole("menuitem").filter({ hasText: name }).click();
  await expect(other.locator(".dx-person")).toContainText(name);
  await other.close();
}

for (const { size, viewport } of [
  { size: "1440", viewport: { width: 1440, height: 900 } },
  { size: "390", viewport: { width: 390, height: 844 } },
]) {
  test.describe(size, () => {
    test.use({ viewport });

    test("after a press in an order's page", async ({ page, picture }) => {
      const draft = await storeNewDraft();
      await signInAs(page, "SUPPORT", { fresh: true });
      await page.goto(`/orders/${draft.orderNo}`);
      const quantity = page.getByRole("textbox", { name: "Quantity, line 1" });
      await expect(quantity).toHaveValue("2");
      await quantity.fill("5");
      await untilQuiet(page);
      await picture(`other-tab-1-typed-${size}`);

      await signInAtAnotherTab(page, "Priya Nair");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText(/^You are now Priya Nair/)).toBeVisible();
      await expect(quantity).toHaveValue("2");
      await untilQuiet(page);
      await picture(`other-tab-2-pressed-${size}`);
    });

    test("in a tab that nobody touches", async ({ page, picture }) => {
      const line = page.waitForRequest("**/api/v1/live");
      await signInAs(page, "SUPPORT", { fresh: true });
      await page.goto("/workflows");
      await line;
      await untilQuiet(page);
      await signInAtAnotherTab(page, "Grace Ong");
      await submitNewOrder();
      await expect(page.getByText(/^You are now Grace Ong/)).toBeVisible({
        timeout: 20_000,
      });
      await expect(
        page.getByRole("heading", { name: /Good \w+, Grace/ }),
      ).toBeVisible();
      await untilQuiet(page);
      await picture(`other-tab-3-home-${size}`);
    });
  });
}
