import {
  expect,
  signInAs,
  slowDownloads,
  untilQuiet,
  wordsAreCut,
} from "../src/index.js";
import { test } from "../src/picture.js";

// An audit pack (#232): where it is asked for, what the dialog says before
// anybody takes one, and the corner while it comes.

for (const { width, height, phone } of [
  { width: 1440, height: 900, phone: false },
  { width: 1366, height: 768, phone: false },
  { width: 390, height: 844, phone: true },
]) {
  const size = String(width);
  test.describe(`at ${size}`, () => {
    test.use({
      viewport: { width, height },
      hasTouch: phone,
      isMobile: phone,
    });

    test("of an order, from its documents", async ({ page, picture }) => {
      await signInAs(page, "SUPPORT", { fresh: true });
      await page.goto("/orders/SO-0006?tab=documents");
      const button = page.getByRole("button", { name: "Audit pack" });
      await button.scrollIntoViewIfNeeded();
      await untilQuiet(page);
      await picture(`pack-tab-${size}`);
      await button.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByText(/^\d+ papers$/)).toBeVisible();
      await picture(`pack-order-${size}`);
      await dialog.getByText(/more (?:is|are) in the index/).click();
      await picture(`pack-reasons-${size}`);
    });

    test("of a month, from Orders", async ({ page, picture }) => {
      test.setTimeout(120_000);
      await signInAs(page, "FINANCE", { fresh: true });
      await page.goto("/orders");
      await untilQuiet(page);
      await page.getByRole("button", { name: "More", exact: true }).click();
      const entry = page.getByRole("menuitem", { name: "Audit pack" });
      await expect(entry).toBeVisible();
      await picture(`pack-more-${size}`);
      await entry.click();
      const dialog = page.getByRole("dialog");
      const month = dialog.getByRole("combobox", { name: "Month" });
      await expect(month).toBeVisible();
      await picture(`pack-ask-${size}`);
      await month.click();
      await page.getByRole("option").nth(1).click();
      await expect(dialog.getByText(/^\d+ papers, \d+ orders$/)).toBeVisible();
      await picture(`pack-month-${size}`);
      await slowDownloads(page, 300_000);
      const coming = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Download" }).click();
      const count = page.getByText(/^\d+ of \d+ papers$/);
      await expect(count).toBeVisible();
      await picture(`pack-corner-${size}`);
      await coming;
      const done = page.getByText("The audit pack was downloaded.");
      await expect(done).toBeVisible();
      expect(await wordsAreCut(done)).toBe(false);
      await picture(`pack-done-${size}`);
    });

    test("of a customer and of a vendor, from their pages", async ({
      page,
      picture,
    }) => {
      await signInAs(page, "SUPPORT", { fresh: true });
      for (const [name, path] of [
        ["customer", "/master-data/customers/C-0006"],
        ["vendor", "/master-data/vendors/V-0003"],
      ] as const) {
        await page.goto(path);
        const button = page.getByRole("button", { name: "Audit pack" });
        await expect(button).toBeVisible();
        await untilQuiet(page);
        await picture(`pack-${name}-page-${size}`);
        await button.click();
        const dialog = page.getByRole("dialog");
        await expect(
          dialog.getByRole("button", { name: "Cancel" }),
        ).toBeVisible();
        await untilQuiet(page);
        await picture(`pack-${name}-${size}`);
      }
    });
  });
}
