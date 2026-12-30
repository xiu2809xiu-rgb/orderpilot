import {
  chooseAttachment,
  chooseOrder,
  expect,
  exportAsCsv,
  openItemsAndHoldTheRest,
  signInAs,
  slowUploads,
  storeNewDraft,
  tellTheReading,
  WAITING_MOMENTS,
} from "../src/index.js";
import { test } from "../src/picture.js";

// The long waits of the app (#729): a purchase order is sent, stored and read,
// and an export is put together. The files are real, and so are the server's
// answers but one: how far the reading is. The Mock AI is too quick to be seen,
// so the page is told each moment in turn.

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

    test("a purchase order is sent and read", async ({ page, picture }) => {
      test.setTimeout(120_000);
      await signInAs(page, "SUPPORT", { fresh: true });
      await chooseOrder(page, { padding: 240_000 });
      await slowUploads(page, 20_000);
      const tell = await tellTheReading(page);
      const stored = tell("waiting");
      await page.getByRole("button", { name: "Read with Spark" }).click();
      await page.mouse.move(1, 1);
      const bar = page.getByRole("progressbar", { name: /^Reading / });
      await expect
        .poll(async () => Number(await bar.getAttribute("aria-valuenow")))
        .toBeGreaterThan(8);
      await picture(`wait-sending-${String(width)}`);
      await stored;
      for (const moment of [...WAITING_MOMENTS, "stopped"] as const) {
        await tell(moment);
        await picture(`wait-${moment}-${String(width)}`);
      }
    });

    test("a purchase order has been read", async ({ page, picture }) => {
      await signInAs(page, "SUPPORT", { fresh: true });
      await chooseOrder(page);
      await page.getByRole("button", { name: "Read with Spark" }).click();
      await expect(
        page.getByRole("group", { name: "Fields found" }),
      ).toBeVisible({ timeout: 30_000 });
      await page.mouse.move(1, 1);
      await picture(`wait-read-${String(width)}`);
    });

    test("a file is attached to an order", async ({ page, picture }) => {
      const { orderNo } = await storeNewDraft();
      await signInAs(page, "SUPPORT", { fresh: true });
      const dialog = await chooseAttachment(page, orderNo, {
        padding: 240_000,
      });
      await slowUploads(page, 20_000);
      await dialog.getByRole("button", { name: "Attach", exact: true }).click();
      await page.mouse.move(1, 1);
      const bar = dialog.getByRole("progressbar");
      await expect
        .poll(async () => Number(await bar.getAttribute("aria-valuenow")))
        .toBeGreaterThan(10);
      await picture(`wait-attach-${String(width)}`);
    });

    test("an export is put together", async ({ page, picture }) => {
      await signInAs(page, "SUPPORT");
      const letGo = await openItemsAndHoldTheRest(page);
      await exportAsCsv(page);
      await expect(page.getByText(/^200 of \d+ rows$/)).toBeVisible();
      await page.mouse.move(1, 1);
      await picture(`wait-export-${String(width)}`);
      const file = page.waitForEvent("download");
      letGo();
      await file;
      await expect(page.getByText("The file was downloaded.")).toBeVisible();
      await picture(`wait-exported-${String(width)}`);
    });
  });
}
