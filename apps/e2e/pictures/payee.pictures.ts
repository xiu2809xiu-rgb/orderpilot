import type { Page } from "@playwright/test";
import {
  closeHoldsOf,
  decideTheFields,
  expect,
  signInAs,
  storeDemoInvoice,
} from "../src/index.js";
import { test } from "../src/picture.js";

// Who a proforma invoice asks to be paid (#633, ADR 0113), as Support: a
// vendor's paper with another account than the one on record, from the question
// to the hold, and one of Spectra's own, which asks nobody.

/** Reads a demo paper as a new sign-in, which has ten uploads an hour of its own. */
async function read(page: Page, fileName: string) {
  await signInAs(page, "SUPPORT", { fresh: true });
  await storeDemoInvoice(page, fileName);
  const card = page.getByRole("region", { name: "Who gets paid" });
  await expect(card).toBeVisible();
  return card;
}

for (const { size, viewport } of [
  { size: "1440", viewport: { width: 1440, height: 1200 } },
  { size: "390", viewport: { width: 390, height: 1500 } },
] as const) {
  test.describe(size, () => {
    test.use({ viewport });

    test("a vendor's paper with another account than the one on record", async ({
      page,
      picture,
    }) => {
      test.setTimeout(150_000);
      // The run before this one left its hold.
      await closeHoldsOf("V-0003");
      const card = await read(page, "vendor-pi-po-0061-other-account.pdf");
      const useVendor = card.getByRole("button", {
        name: "Use vendor V-0003 Quenby Origin Works",
      });
      const shown = async (state: string) => {
        await card.evaluate((element) => {
          element.scrollIntoView({ block: "center" });
        });
        await picture(`payee-${state}-${size}`);
      };
      await expect(useVendor).toBeVisible();
      await shown("1-question");

      await useVendor.click();
      await card
        .getByRole("button", { name: "Type it instead: account number" })
        .click();
      await expect(
        card.getByRole("textbox", { name: /Account number/ }),
      ).toBeFocused();
      await shown("2-typing");

      await card
        .getByRole("button", { name: "Use what is printed: account number" })
        .click();
      await card.getByRole("button", { name: "Save who gets paid" }).click();
      await expect(card.getByText("Different bank details")).toBeVisible();
      await shown("3-different");

      await decideTheFields(page, (label) => {
        throw new Error(`Nothing should be left to type: ${label}`);
      });
      await page.getByRole("button", { name: "Confirm the document" }).click();
      await expect(
        page.getByRole("heading", { name: "Confirmed by you" }),
      ).toBeFocused();
      await expect(card.getByText("Payments on hold")).toBeVisible();
      await shown("4-on-hold");
    });

    test("Spectra's own paper", async ({ page, picture }) => {
      const card = await read(page, "pi-so-0051.pdf");
      await expect(
        card.getByText(/this is Spectra's own proforma invoice\.$/),
      ).toBeVisible();
      await card.evaluate((element) => {
        element.scrollIntoView({ block: "center" });
      });
      await picture(`payee-5-own-${size}`);
    });
  });
}
