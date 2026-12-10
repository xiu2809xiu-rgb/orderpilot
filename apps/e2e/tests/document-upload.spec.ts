import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, signInAs, test } from "../src/index.js";

// P-18, step 1 (#487): a Support user chooses a PDF, says it is synthetic demo
// data, presses Read, and the server stores it. A demo PDF is sent under
// another file name, so the page's two scripted samples do not take it: the
// page must stop at "Stored". The bytes get a comment after the end marker,
// which a PDF reader ignores, so each run sends a file the server has not seen:
// the same file from the same sign-in would come back as "Already stored".

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-table-so-0115.pdf",
);

test("Support stores a demo PDF sent under another name and sees Stored", async ({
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

  await expect(page.getByText("Stored", { exact: true })).toBeVisible();
  await expect(
    page.getByText(
      /customer order \u2013 copy\.pdf, .*fingerprint [0-9a-f]{12}/,
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Reading your own document comes in the next step.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Review what Spark read" }),
  ).toHaveCount(0);
});
