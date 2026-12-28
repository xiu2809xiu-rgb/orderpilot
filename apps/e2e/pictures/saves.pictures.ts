import type { Locator, Page } from "@playwright/test";
import { expect, signInAs, storeNewDraft, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// A button that stores something, before, during and after its work (#729). The
// server's answer is held for the ring, and the tick is made to stay.

/** How long a tick stands, in milliseconds (apps/web, useProgress.ts). */
const DONE_MS = 1_200;

test.beforeEach(async ({ page }) => {
  await page.addInitScript((stands) => {
    const later = window.setTimeout.bind(window);
    window.setTimeout = ((run: () => void, wait?: number) =>
      later(run, wait === stands ? 600_000 : wait)) as typeof setTimeout;
  }, DONE_MS);
});

type Picture = (name: string, part?: Locator) => Promise<void>;

/** Three pictures: the button at rest, while it works, and with its tick. */
async function takeTheWork(
  page: Page,
  picture: Picture,
  name: string,
  { button, part, address, answer }: Work,
) {
  let letGo: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  await page.route(address, async (asked) => {
    if (asked.request().method() === "GET") return asked.fallback();
    await held;
    return answer === undefined
      ? asked.continue()
      : asked.fulfill({ status: 201, json: answer });
  });
  await untilQuiet(page);
  await picture(`${name}-1`, part);
  await button.press("Enter");
  await expect(button).toHaveAttribute("data-progress", "working");
  // By now a screen reader has heard of it, and the buttons beside it are grey.
  await expect(
    page.locator("[aria-live]").filter({ hasText: "Working on it" }),
  ).toHaveCount(1);
  await picture(`${name}-2`, part);
  letGo();
  await expect(button).toHaveAttribute("data-progress", "done");
  await picture(`${name}-3`, part);
}

interface Work {
  button: Locator;
  part: Locator;
  address: string;
  answer?: unknown;
}

for (const { width, height, phone } of [
  { width: 1440, height: 900, phone: false },
  { width: 390, height: 844, phone: true },
]) {
  test.describe(`at ${String(width)}`, () => {
    test.use({
      viewport: { width, height },
      deviceScaleFactor: 2,
      hasTouch: phone,
      isMobile: phone,
    });

    test("Save on a draft order", async ({ page, picture }) => {
      const { orderNo } = await storeNewDraft();
      await signInAs(page, "SUPPORT");
      await page.goto(`/orders/${orderNo}`);
      await page.getByRole("textbox", { name: "Quantity, line 1" }).fill("3");
      const button = page.getByRole("button", { name: "Save", exact: true });
      await takeTheWork(page, picture, `save-order-${String(width)}`, {
        button,
        part: button.locator("xpath=ancestor::*[@role='group'][1]"),
        address: `**/orders/${orderNo}`,
      });
      // The whole page, with the message that has the same tick.
      await picture(`save-page-${String(width)}`);
    });

    test("Confirm payment", async ({ page, picture }) => {
      await signInAs(page, "FINANCE");
      await page.goto("/workflows/orders/SO-0004");
      await page.getByLabel("Amount (USD)").fill("1250.00");
      await page.getByLabel("Bank reference").fill("TT-1");
      await page.getByLabel("Paid on").fill("2026-11-02");
      const button = page.getByRole("button", { name: "Confirm payment" });
      await takeTheWork(page, picture, `save-payment-${String(width)}`, {
        button,
        part: button.locator("xpath=ancestor::form[1]"),
        address: "**/orders/SO-0004/payments",
        answer: { data: { paymentId: "00000000-0000-4000-8000-0000000000b1" } },
      });
    });
  });
}
