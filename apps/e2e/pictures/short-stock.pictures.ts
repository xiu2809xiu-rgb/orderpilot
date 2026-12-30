import type { Page } from "@playwright/test";
import {
  callAs,
  expect,
  holdNewOrderForStock,
  packOrder,
  shortOrderToPack,
  signInAs,
  untilQuiet,
} from "../src/index.js";
import { test } from "../src/picture.js";

// What the lines of an order entered here say of the stock (#738): short while
// the warehouse still has to pack the goods, covered once it has, and "Not
// needed" once the order is cancelled.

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

async function linesOf(page: Page, orderNo: string, words: RegExp) {
  await page.goto(`/orders/${orderNo}`);
  const lines = page.getByRole("region", { name: "Order lines" });
  const stock = lines.getByText(words);
  await expect(stock).toBeVisible();
  // The last column: on a phone the table has to be scrolled to it.
  await stock.scrollIntoViewIfNeeded();
  await untilQuiet(page);
  return lines;
}

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    test("before and after packing", async ({ page, picture }) => {
      const orderNo = await shortOrderToPack();
      await signInAs(page, "SUPPORT");
      await picture(
        `short-stock-to-pack-${size}`,
        await linesOf(page, orderNo, /^Short [\d,]+$/),
      );
      await packOrder(orderNo);
      await picture(
        `short-stock-packed-${size}`,
        await linesOf(page, orderNo, /^Covered$/),
      );
    });

    test("cancelled", async ({ page, picture }) => {
      const orderNo = await holdNewOrderForStock();
      const { status } = await callAs(
        "SUPPORT",
        "POST",
        `/workflows/orders/${orderNo}/cancel`,
        { reason: "The customer no longer needs the goods." },
      );
      expect(status).toBe(200);
      await signInAs(page, "SUPPORT");
      await picture(
        `short-stock-cancelled-${size}`,
        await linesOf(page, orderNo, /^Not needed$/),
      );
    });
  });
}
