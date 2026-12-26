import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, signInAs, test } from "../src/index.js";

// P-18, steps 1, 2 and 5 (#487, #488, #503): a Support user chooses a PDF, says
// it is synthetic demo data, presses Read, the server stores it, reads its text
// and then its fields (the Mock AI, by fixed rules). A demo PDF is sent under
// another file name, so the page's two scripted samples do not take it: the page
// ends with the fields found, a box on the page for each, and no scripted
// review. The bytes get a comment after the end marker, which a PDF reader
// ignores, so each run sends a file the server has not seen: the same file from
// the same sign-in would come back as "Already stored" (and, at NEEDS_REVIEW,
// as the same document).

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-table-so-0115.pdf",
);

test("Support stores a demo PDF sent under another name, and sees it read", async ({
  page,
}) => {
  const original = await readFile(DEMO_PDF);
  const buffer = Buffer.concat([
    original,
    Buffer.from(`\n% end-to-end run ${randomUUID()}\n`),
  ]);
  await signInAs(page, "SUPPORT");
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles({
    name: "customer order \u2013 copy.pdf",
    mimeType: "application/pdf",
    buffer,
  });
  // The row reads "Ready" with a note beside it in one line, so the note is
  // the text that stands alone.
  await expect(
    page.getByText("Checked in your browser", { exact: true }),
  ).toBeVisible();

  // No answer is chosen for the person: Read waits for one.
  const read = page.getByRole("button", { name: "Read with Spark" });
  await expect(read).toBeDisabled();
  await page
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
  await expect(read).toBeEnabled();
  await read.click();

  // The server stores the file, reads its text, then its fields: the steps, then the counts.
  const steps = page.getByRole("list", { name: /^Steps for customer order/ });
  await expect(steps).toContainText("Stored");
  await expect(
    page.getByText(/^Read \d+ pages? and \d+ pieces? of text$/),
  ).toBeVisible({ timeout: 30_000 });
  await expect(steps).toContainText("Read the text");
  await expect(steps).toContainText("Read what the document is");
  await expect(steps).toContainText("Read the fields");

  await expectItsFields(page);
  // The document is in the address, so a reload follows it again, to the same fields.
  await expect(page).toHaveURL(/[?&]document=[0-9a-f-]{36}/);
  await page.reload();
  await expect(
    page.getByText(/^Read \d+ pages? and \d+ pieces? of text$/),
  ).toBeVisible({ timeout: 30_000 });
  await expectItsFields(page);
  await expect(
    page.getByRole("heading", { name: "Review what Spark read" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open the demo review" }),
  ).toHaveCount(0);
});

/**
 * The fields of po-table-so-0115 as the Mock AI reads them: one known value in
 * the list, its box on the page where the text is printed, and the two plain
 * sentences that nothing is confirmed and that confidence is not an accuracy.
 */
async function expectItsFields(page: Page) {
  const fields = page.getByRole("group", { name: "Fields found" });
  await expect(fields).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByText("Read by: Mock AI, by fixed rules", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Nothing is confirmed yet, and no order is made.", {
      exact: true,
    }),
  ).toBeVisible();
  const row = fields.getByRole("button", { name: /^PO number/ });
  await expect(row).toContainText("PO-BD-4898");

  // The box is on the drawn page, inside it, and lights with its row.
  const box = page.getByRole("button", {
    name: "PO number: PO-BD-4898",
    exact: true,
  });
  await expect(box).toBeVisible({ timeout: 30_000 });
  const sheet = page.locator('[data-slot="page-sheet"][data-drawn="true"]');
  const sheetBox = await sheet.boundingBox();
  const fieldBox = await box.boundingBox();
  expect(sheetBox).not.toBeNull();
  expect(fieldBox).not.toBeNull();
  if (sheetBox && fieldBox) {
    expect(fieldBox.x).toBeGreaterThanOrEqual(sheetBox.x - 4);
    expect(fieldBox.y).toBeGreaterThanOrEqual(sheetBox.y - 4);
    expect(fieldBox.x + fieldBox.width).toBeLessThanOrEqual(
      sheetBox.x + sheetBox.width + 4,
    );
    expect(fieldBox.y + fieldBox.height).toBeLessThanOrEqual(
      sheetBox.y + sheetBox.height + 4,
    );
  }
  await row.click();
  await expect(box).toHaveAttribute("data-selected", "true");
  await expect(row).toHaveAttribute("aria-pressed", "true");
}
