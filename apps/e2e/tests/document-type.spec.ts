import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { checkPage, expect, signInAs, test } from "../src/index.js";

// A-1 (#64, A-2 #65): a document of a type that is not read has a type and no
// fields to show. A demo PI is sent under a name that says nothing of its kind,
// so that only what is printed on it tells the reader. Support sees "Proforma
// invoice" and a page with no field list, cannot confirm the document until its
// type is decided, changes the type to an air waybill (a PI itself is read once
// its type is decided, ADR 0096, and has its own walk in
// document-fields-types.spec.ts), confirms both, reloads and sees it read only.
// One upload, within the limit of 10 an hour for one sign-in.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/pi-so-0051.pdf",
);

test("a document of a type that is not read has no fields, and Support changes its type to an air waybill and confirms it and then the document", async ({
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
      "OrderPilot reads its fields once you decide it is a proforma invoice.",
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

  await page.getByRole("button", { name: "Change type" }).click();
  await page.getByLabel("Type of the document").click();
  await page.getByRole("option", { name: "Air waybill (AWB)" }).click();
  await page.getByRole("button", { name: "Save type" }).click();
  await expect(
    page.getByText(/^Changed to Air waybill \(AWB\) by you, /),
  ).toBeVisible();
  await expect(
    page.getByText("OrderPilot does not read the fields of this type yet."),
  ).toBeVisible();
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
