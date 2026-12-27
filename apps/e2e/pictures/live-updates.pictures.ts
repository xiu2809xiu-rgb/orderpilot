import {
  changeDraft,
  expect,
  signInAs,
  storeNewDraft,
  untilQuiet,
} from "../src/index.js";
import { test } from "../src/picture.js";

// The notice of a page about one record (P-15 step 2): Support has a draft
// open and has typed a quantity when the Product manager saves another one. The
// page says so, asks before what was typed is lost, and then shows the latest.
// And the notice of a page that nobody has used for half an hour (#716).

for (const { size, viewport } of [
  { size: "1440", viewport: { width: 1440, height: 900 } },
  { size: "390", viewport: { width: 390, height: 844 } },
]) {
  test.describe(size, () => {
    test.use({ viewport });

    test("the notice", async ({ page, picture }) => {
      const draft = await storeNewDraft();
      const line = page.waitForRequest("**/api/v1/live");
      await signInAs(page, "SUPPORT");
      await page.goto(`/orders/${draft.orderNo}`);
      const quantity = page.getByRole("textbox", { name: "Quantity, line 1" });
      await expect(quantity).toHaveValue("2");
      await line;
      await untilQuiet(page);
      await quantity.fill("5");

      await changeDraft("PRODUCT_MANAGER", draft, "7");
      const notice = page.getByTestId("page-changed");
      await expect(notice).toBeVisible();
      await picture(`live-1-notice-${size}`);

      await notice.getByRole("button", { name: "Show the latest" }).click();
      await expect(notice).toContainText("What you typed here");
      await picture(`live-2-question-${size}`);

      await notice.getByRole("button", { name: "Show it anyway" }).click();
      await expect(quantity).toHaveValue("7");
      await untilQuiet(page);
      await picture(`live-3-latest-${size}`);
    });

    test("a page that rests", async ({ page, picture }) => {
      // The page's own clock, so that half an hour takes no time.
      await page.clock.install();
      const line = page.waitForRequest("**/api/v1/live");
      await signInAs(page, "SUPPORT");
      await page.goto("/orders");
      await line;
      await untilQuiet(page);
      await page.clock.fastForward("31:00");
      await expect(page.getByTestId("page-rests")).toBeVisible();
      await untilQuiet(page);
      await picture(`live-4-rests-${size}`);
    });
  });
}
