import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { checkPage, expect, signInAs, test } from "../src/index.js";

// A-1 (#64): a document that is not a customer PO has a type and no fields to
// show. A demo PI is sent under a name that says nothing of its kind, so that
// only what is printed on it tells the reader. Support sees "Proforma invoice"
// and a page with no field list, cannot confirm the document until the type
// is confirmed, confirms both, reloads and sees it read only. The change to
// Customer PO is covered at the HTTP level: the PO reader on a PI's text gives
// a long list of required fields to decide, which this walk does not need.
// One upload, within the limit of 10 an hour for one sign-in.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/pi-so-0051.pdf",
);

test("a PI is read as a proforma invoice with no fields, and Support confirms its type and then the document", async ({
  page,
}) => {
  const original = await readFile(DEMO_PDF);
  await signInAs(page, "SUPPORT");
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles({
    name: "scan 0042.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.concat([
      original,
      Buffer.from(`\n% end-to-end type ${randomUUID()}\n`),
    ]),
  });
  await page
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
  await page.getByRole("button", { name: "Read with Spark" }).click();

  await expect(
    page.getByRole("heading", { name: "Document type" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page
      .getByRole("region", { name: "Document type" })
      .getByText("Proforma invoice", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("group", { name: "Fields found" })).toHaveCount(
    0,
  );
  await expect(
    page.getByText(
      "OrderPilot reads only a customer PO's fields for now. A later version reads the fields of this type too.",
    ),
  ).toBeVisible();

  // Confirm the document waits for the type, and says why.
  const confirmDocument = page.getByRole("button", {
    name: "Confirm the document",
  });
  await expect(confirmDocument).toBeDisabled();
  await expect(
    page.getByText("Decide the document's type first."),
  ).toBeVisible();
  // Each scheme from a fresh load, as a person opens the page in it: on a
  // loaded page the switch is checked while the colours are still moving.
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.reload();
    await expect(confirmDocument).toBeDisabled({ timeout: 30_000 });
    await checkPage(page);
  }

  await page.getByRole("button", { name: "Confirm type" }).click();
  await expect(page.getByText(/^Confirmed by you, /)).toBeVisible();
  await expect(page.getByRole("button", { name: "Change type" })).toBeFocused();
  await expect(confirmDocument).toBeEnabled();
  await confirmDocument.click();
  await expect(
    page.getByRole("heading", { name: "Confirmed", exact: true }),
  ).toBeFocused();

  // A reload shows the confirmed document, read only, with Reopen.
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Confirmed", exact: true }),
  ).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("button", { name: "Change type" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.reload();
    await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible({
      timeout: 30_000,
    });
    await checkPage(page);
  }
});
