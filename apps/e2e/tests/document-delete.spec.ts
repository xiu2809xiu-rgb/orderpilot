import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  checkPage,
  expect,
  expectNoButton,
  expectRefused,
  holdButton,
  pressTwice,
  signInAs,
  test,
} from "../src/index.js";

// Step 10 of #486 (#581, ADR 0090): a Support user deletes their own upload
// from the page that follows it, and a role that may not is refused by the
// server whatever the screen shows. The refusal is the proof; the missing
// button is only the hint, and is checked beside it. The demo PO is sent with a
// comment after its end marker so that each run sends a file the server has not
// seen. Each run sends one file: with the other document specs the group stays
// within the limit of 10 uploads an hour for one sign-in.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-boxed-so-0102.pdf",
);

test("Support deletes their own upload after reading it, and the page leaves it", async ({
  page,
}) => {
  const original = await readFile(DEMO_PDF);
  const buffer = Buffer.concat([
    original,
    Buffer.from(`\n% end-to-end delete run ${randomUUID()}\n`),
  ]);
  await signInAs(page, "SUPPORT");
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles({
    name: "customer order to delete.pdf",
    mimeType: "application/pdf",
    buffer,
  });
  await page
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
  await page.getByRole("button", { name: "Read with Spark" }).click();
  await expect(
    page.getByText(/^Read \d+ pages? and \d+ pieces? of text$/),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/[?&]document=[0-9a-f-]{36}/);
  const address = page.url();

  await page.getByRole("button", { name: "Delete upload" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this upload?" });
  await expect(dialog).toBeVisible();
  // Accessible: the question is checked while it is open, before anything is deleted.
  await checkPage(page);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await pressTwice(await holdButton(dialog, "Hold to delete"));

  // The page leaves the upload: the add form is back, without the deleted file, and the
  // address holds no document.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).not.toHaveURL(/[?&]document=/);
  await expect(
    page.getByRole("heading", { name: "Add documents" }),
  ).toBeVisible();
  await expect(page.getByText("customer order to delete.pdf")).toHaveCount(0);
  // The address of the deleted upload now says it is gone, as a notice: nothing
  // failed that could be checked again.
  let asked = 0;
  const id = new URL(address).searchParams.get("document") ?? "";
  page.on("request", (request) => {
    if (request.url().endsWith(`/api/v1/documents/${id}`)) asked += 1;
  });
  await page.goto(address);
  await expect(
    page.getByText(/was removed, or it is not one of yours/),
  ).toBeVisible();
  // A document that is read is asked about every second, and any page asks
  // again when some document changes, as those of the tests beside this one do.
  await page.waitForTimeout(2_500);
  expect(asked).toBe(1);
  await expect(page.getByRole("button", { name: "Check again" })).toHaveCount(
    0,
  );
  await expect(
    page.getByText("Could not check how reading is going"),
  ).toHaveCount(0);
});

test("a Product Manager has no Delete upload button, and the server refuses a direct DELETE", async ({
  page,
}) => {
  await signInAs(page, "PRODUCT_MANAGER");
  await page.goto("/");
  await expectNoButton(page, "Delete upload");
  // A well-formed id: a 403 at the guard comes before the service looks for it.
  const traceId = await expectRefused(
    "PRODUCT_MANAGER",
    "DELETE",
    "/documents/0198f2c8-0000-7000-8000-000000000000",
  );
  expect(traceId).toMatch(/^e2e-/);
});
