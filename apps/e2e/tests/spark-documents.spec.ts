import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { checkPage, expect, signInAs, test } from "../src/index.js";

// #586 (ADR 0092): Spark reads a person's own upload and shows the page it
// read. A synthetic copy of a demo PO is sent with a comment after its end
// marker, so each run sends bytes the server has not seen (as the delete spec
// does), and the run waits for its text to be read. The Mock AI answers, so no
// model and no key are involved. Each run sends one file: with the other
// document specs the group stays within the limit of 10 uploads an hour.
// Each test signs in afresh: its own demo session owns its own uploads, so
// "my latest upload" is this run's, and its questions use its own per-minute
// window, not the one the other Spark specs share.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-boxed-so-0102.pdf",
);
// Long on purpose, as people name files: the chip must wrap it inside the panel.
const NAME = "spark reads this synthetic purchase order from the demo set.pdf";

async function uploadAndWait(page: Page): Promise<void> {
  const original = await readFile(DEMO_PDF);
  const buffer = Buffer.concat([
    original,
    Buffer.from(`\n% end-to-end spark documents run ${randomUUID()}\n`),
  ]);
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles({
    name: NAME,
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
}

test("Support asks Spark about their upload, sees the page it read, and follows it with Spark still open", async ({
  page,
}) => {
  await signInAs(page, "SUPPORT", { fresh: true });
  await uploadAndWait(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Spark", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spark" });
  await dialog
    .getByRole("textbox", { name: "Ask Spark" })
    .fill("What is in my latest upload?");
  await page.keyboard.press("Enter");

  // What Spark looked at: the document and its page, as a chip that opens the review page.
  const chip = dialog.getByRole("link", { name: /^Document .*page 1/ });
  await expect(chip).toBeVisible({ timeout: 30_000 });
  await expect(chip).toHaveAttribute(
    "href",
    /\/upload\?document=[0-9a-f-]{36}&page=1$/,
  );
  // A long file name wraps inside the panel: nothing runs past its edge or scrolls it sideways.
  const panel = await dialog.boundingBox();
  const chipBox = await chip.boundingBox();
  if (panel === null || chipBox === null)
    throw new Error("No box for the panel or the chip.");
  expect(chipBox.x + chipBox.width).toBeLessThanOrEqual(panel.x + panel.width);
  const conversation = dialog.getByRole("list", {
    name: "Conversation with Spark",
  });
  expect(
    await conversation.evaluate((list) => list.scrollWidth - list.clientWidth),
  ).toBeLessThanOrEqual(0);

  // Show page draws the page in the browser; focus stays on the button.
  const show = dialog.getByRole("button", { name: "Show page 1" });
  await show.click();
  await expect(
    dialog.getByRole("img", { name: `Page 1 of ${NAME}` }),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    dialog.getByRole("button", { name: "Show page 1" }),
  ).toBeFocused();
  // A drawn page in the open panel passes axe.
  await checkPage(page);

  // Following the chip opens the review page at that page, and Spark is still open with its conversation.
  await chip.click();
  await expect(page).toHaveURL(/\/upload\?document=[0-9a-f-]{36}&page=1$/);
  await expect(dialog).toBeVisible();
  await expect(
    dialog
      .getByRole("list", { name: "Conversation with Spark" })
      .getByText("What is in my latest upload?"),
  ).toBeVisible();
  await expect(chip).toBeFocused();
  // The page's own drawing, not the panel's: the page changes in a view
  // transition, and until it has, React hears no key and puts focus back.
  await expect(
    page
      .locator("#main")
      .getByRole("img", { name: `Page 1 of ${NAME}` })
      .first(),
  ).toBeVisible({ timeout: 15_000 });

  // #688: asked to open the upload, Spark offers a button that names it, and
  // the long name wraps inside the panel.
  const field = dialog.getByRole("textbox", { name: "Ask Spark" });
  await field.fill("Open my last upload");
  await field.press("Enter");
  const button = dialog.getByRole("link", {
    name: `Open your upload ${NAME}`,
  });
  await expect(button).toBeVisible({ timeout: 30_000 });
  await expect(button).toHaveAttribute(
    "href",
    /\/upload\?document=[0-9a-f-]{36}$/,
  );
  const buttonBox = await button.boundingBox();
  if (buttonBox === null) throw new Error("No box for the button.");
  expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(
    panel.x + panel.width,
  );
  expect(
    await conversation.evaluate((list) => list.scrollWidth - list.clientWidth),
  ).toBeLessThanOrEqual(0);
  await checkPage(page);
  await button.click();
  await expect(page).toHaveURL(/\/upload\?document=[0-9a-f-]{36}$/);
  await expect(dialog).toBeVisible();
});

test("a Warehouse user is not offered the tools, so Spark says whose papers it can open instead", async ({
  page,
}) => {
  await signInAs(page, "WAREHOUSE", { fresh: true });
  await page.goto("/");
  await page.getByRole("button", { name: "Spark", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spark" });
  await dialog
    .getByRole("textbox", { name: "Ask Spark" })
    .fill("What is in my latest upload?");
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByText(
      /^Your role does not upload documents, so I have none of yours to look through\./,
    ),
  ).toBeVisible({
    timeout: 30_000,
  });
  await expect(dialog.getByRole("link", { name: /^Document / })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /^Show page/ })).toHaveCount(
    0,
  );
});
