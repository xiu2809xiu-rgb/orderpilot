import type { Page } from "@playwright/test";
import {
  expect,
  packOrder,
  sendPiOfNewOrder,
  shortOrderToPack,
  signInAs,
  untilQuiet,
} from "../src/index.js";
import { test } from "../src/picture.js";

// Who finished each step of an order entered here, and when (#803): on its
// steps page, in its quick look and on its own page.

const SIZES = [
  { size: "1440", tall: 1500, use: { viewport: { width: 1440, height: 900 } } },
  {
    size: "390",
    tall: 2400,
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
];

async function openQuickLook(page: Page, orderNo: string) {
  await page.goto(`/orders?search=${orderNo}`);
  await page.getByRole("button", { name: `Actions for ${orderNo}` }).click();
  await page.getByRole("menuitem", { name: "Quick look" }).click();
  const panel = page.getByRole("dialog");
  await expect(panel).toBeVisible();
  await untilQuiet(page);
  return panel;
}

for (const { size, tall, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    test("an order whose PI has been sent", async ({ page, picture }) => {
      const orderNo = await sendPiOfNewOrder();
      await signInAs(page, "SUPPORT");
      await page.goto(`/orders/${orderNo}`);
      await expect(
        page.getByRole("region", { name: "Order lines" }),
      ).toBeVisible();
      await untilQuiet(page);
      await picture(`steps-order-page-${size}`);

      const panel = await openQuickLook(page, orderNo);
      await panel.getByRole("tab", { name: /^Step 2 of 9/ }).click();
      await picture(`steps-quick-look-${size}`);

      // The page scrolls in a panel of its own, so a taller window shows it whole.
      await page.setViewportSize({ width: use.viewport.width, height: tall });
      await page.goto(`/workflows/orders/${orderNo}`);
      await expect(
        page.getByRole("region", { name: "Timeline" }),
      ).toBeVisible();
      await untilQuiet(page);
      await picture(`steps-page-${size}`);
    });

    test("an order on credit terms, packed and not paid", async ({
      page,
      picture,
    }) => {
      const orderNo = await shortOrderToPack();
      await packOrder(orderNo);
      await signInAs(page, "SUPPORT");
      const panel = await openQuickLook(page, orderNo);
      await panel.getByRole("tab", { name: /^Step 4 of 9/ }).click();
      await picture(`steps-on-credit-quick-look-${size}`);

      await page.setViewportSize({ width: use.viewport.width, height: tall });
      await page.goto(`/workflows/orders/${orderNo}`);
      await expect(
        page.getByRole("region", { name: "Timeline" }),
      ).toBeVisible();
      await untilQuiet(page);
      await picture(`steps-on-credit-page-${size}`);
    });
  });
}
