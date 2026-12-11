import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, signInAs, test } from "../src/index.js";

// P-18, steps 1 and 2 (#487, #488): a Support user chooses a PDF, says it is
// synthetic demo data, presses Read, the server stores it and then reads its
// text. A demo PDF is sent under another file name, so the page's two scripted
// samples do not take it: the page must stop at the read summary. The bytes get a comment after the end marker,
// which a PDF reader ignores, so each run sends a file the server has not seen:
// the same file from the same sign-in would come back as "Already stored".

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

  // The server stores the file, then reads it: the steps, then the counts.
  const steps = page.getByRole("list", { name: /^Steps for customer order/ });
  await expect(steps).toContainText("Stored");
  await expect(
    page.getByText(/^Read \d+ pages? and \d+ pieces? of text$/),
  ).toBeVisible({ timeout: 30_000 });
  await expect(steps).toContainText("Read the text");
  await expect(
    page.getByText("Its fields come in the next step.", { exact: true }),
  ).toBeVisible();
  // The document is in the address, so a reload follows it again.
  await expect(page).toHaveURL(/[?&]document=[0-9a-f-]{36}/);
  await page.reload();
  await expect(
    page.getByText(/^Read \d+ pages? and \d+ pieces? of text$/),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole("heading", { name: "Review what Spark read" }),
  ).toHaveCount(0);
});
