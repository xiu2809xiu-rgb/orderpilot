import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { decideTheFields, expect, signInAs } from "../src/index.js";
import { test } from "../src/picture.js";
import { vendorPaper } from "../src/vendor-paper.js";

// Who a proforma invoice asks to be paid (#633, ADR 0113), as Support: a
// vendor's paper with another account than the one on record, from the question
// to the hold, and one of Spectra's own, which asks nobody. A hold stays, so
// each run takes a vendor that no other run has.

const OWN_PI = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/pi-so-0051.pdf",
);
const VENDORS = {
  "1440-light": { no: "V-0001", name: "Halvorn Components Ltd" },
  "1440-dark": { no: "V-0002", name: "Pelagia Source Co" },
  "390-light": { no: "V-0003", name: "Quenby Origin Works" },
  "390-dark": { no: "V-0004", name: "Zentarro Electronics Co" },
} as const;

/** What to type for a field that the reader left empty, by the words of its name. */
function typedFor(label: string): string {
  if (label.includes("customer")) return "Spectra Demo Pte Ltd";
  if (/date|valid/.test(label)) return "2026-12-01";
  if (/amount|balance|total|price/.test(label)) return "10.00";
  return "Checked by a person";
}

/** Uploads a PI as a new sign-in, confirms its type and waits for its fields. */
async function read(page: Page, name: string, paper: Buffer) {
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer: Buffer.concat([
      paper,
      Buffer.from(`\n% picture ${randomUUID()}\n`),
    ]),
  });
  await page
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
  await page.getByRole("button", { name: "Read with Spark" }).click();
  await page
    .getByRole("region", { name: "Document type" })
    .getByRole("button", { name: "Confirm type" })
    .click({ timeout: 30_000 });
  await expect(page.getByRole("group", { name: "Fields found" })).toBeVisible({
    timeout: 30_000,
  });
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
      browser,
      picture,
    }, { project }) => {
      test.setTimeout(150_000);
      const { no, name } =
        VENDORS[`${size}-${project.name === "dark" ? "dark" : "light"}`];
      const card = await read(
        page,
        "vendor proforma.pdf",
        await vendorPaper(browser, {
          vendor: name,
          number: "PI-DEMO-7702",
          accountNo: "0000 0000 7702",
          swiftCode: "DEMOZZ00",
          iban: "ZZ00 DEMO 0000 0000 0077 02",
        }),
      );
      const shown = async (state: string) => {
        await card.evaluate((element) => {
          element.scrollIntoView({ block: "center" });
        });
        await picture(`payee-${state}-${size}`);
      };
      await expect(
        card.getByRole("button", { name: `Use vendor ${no} ${name}` }),
      ).toBeVisible();
      await shown("1-question");

      await card
        .getByRole("button", { name: `Use vendor ${no} ${name}` })
        .click();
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

      await decideTheFields(page, typedFor);
      await page.getByRole("button", { name: "Confirm the document" }).click();
      await expect(
        page.getByRole("heading", { name: "Confirmed by you" }),
      ).toBeFocused();
      await expect(card.getByText("Payments on hold")).toBeVisible();
      await shown("4-on-hold");
    });

    test("Spectra's own paper", async ({ page, picture }) => {
      const card = await read(page, "our proforma.pdf", await readFile(OWN_PI));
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
