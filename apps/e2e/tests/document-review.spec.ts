import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { checkPage, expect, signInAs, test } from "../src/index.js";

// P-18, step 6b (#521): a Support user decides what the reader found in their
// own PO. They confirm one field, correct one, mark a line "Not a line", decide
// the rest, confirm the document, reload and see it confirmed, then reopen it.
// The demo PO is sent with a comment after its end marker so that each run
// sends a file the server has not seen. Each run sends one file: with the
// upload and page specs the four of them are within the limit of 10 uploads an
// hour for one sign-in. The type of the document is confirmed first (A-1,
// #64): until it is, Confirm the document waits.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-boxed-so-0102.pdf",
);

/** What to type for a field that has no Confirm, by the words of its name; the kinds are in the shared schema. */
function typedFor(label: string): string {
  if (label.includes("date")) return "2026-12-01";
  if (label.includes("currency")) return "USD";
  if (label.includes("quantity")) return "12";
  if (/price|amount|total|subtotal|tax|freight/.test(label)) return "10.00";
  return "Checked by a person";
}

/**
 * Decides every field that still needs a person, following focus the way a
 * keyboard user does: after each answer focus lands on the next field's
 * Confirm, or its Edit when the value has to be typed, and after the last one
 * Confirm the document can be used.
 *
 * Focus stays on the button just pressed until its answer is saved, then moves
 * on, and after the last field it moves to Confirm the document. So the walk
 * waits for a field's button other than the last one pressed, and presses that
 * button by its name: pressing whatever has focus once confirmed the whole
 * document in CI, when focus reached Confirm the document between two reads.
 * `pressed` is the name of the button pressed just before the walk.
 */
async function decideTheRest(page: Page, pressed: string) {
  const confirmDocument = page.getByRole("button", {
    name: "Confirm the document",
  });
  const focusedName = async () =>
    (await page.locator(":focus").getAttribute("aria-label")) ?? "";
  let last = pressed;
  for (let step = 0; step < 80; step++) {
    let next = "";
    await expect
      .poll(
        async () => {
          next = "";
          if (await confirmDocument.isEnabled()) return "done";
          const name = await focusedName();
          if (/^(Confirm|Edit) /.test(name) && name !== last) next = name;
          return next === "" ? "waiting" : "next";
        },
        { message: "focus on the next field's Confirm or Edit" },
      )
      .not.toBe("waiting");
    if (next === "") break;
    last = next;
    await page.getByRole("button", { name: next, exact: true }).click();
    if (next.startsWith("Edit ")) {
      await page
        .getByRole("textbox", { name: /^Value of / })
        .fill(typedFor(next.toLowerCase()));
      await page.keyboard.press("Enter");
    }
  }
  await expect(confirmDocument).toBeEnabled();
}

test("a Support user confirms and corrects the fields of their own PO, confirms the document, reloads and reopens it", async ({
  page,
}) => {
  const original = await readFile(DEMO_PDF);
  const buffer = Buffer.concat([
    original,
    Buffer.from(`\n% end-to-end review ${randomUUID()}\n`),
  ]);
  await signInAs(page, "SUPPORT");
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles({
    name: "customer order - review.pdf",
    mimeType: "application/pdf",
    buffer,
  });
  await page
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
  await page.getByRole("button", { name: "Read with Spark" }).click();
  const list = page.getByRole("group", { name: "Fields found" });
  await expect(list).toBeVisible({ timeout: 30_000 });

  // The type is a draft until a person decides it: the card is above the
  // fields, the document cannot be confirmed before it, and pressing Confirm
  // type leaves the card saying who decided.
  await expect(
    page.getByRole("heading", { name: "Document type" }),
  ).toBeVisible();
  const typeCard = page.getByRole("region", { name: "Document type" });
  await expect(
    typeCard.getByText("Customer PO", { exact: true }),
  ).toBeVisible();
  await expect(typeCard.getByText("Requires approval")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Confirm the document" }),
  ).toBeDisabled();
  await typeCard.getByRole("button", { name: "Confirm type" }).click();
  await expect(page.getByText(/^Confirmed by you, /).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Change type" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Confirm type" })).toHaveCount(
    0,
  );

  // Confirm one field: its row says so and keeps the reader's confidence.
  const confirm = list.getByRole("button", {
    name: /^Confirm (?!the document)/,
  });
  await confirm.first().click();
  await expect(list.getByText(/^Confirmed by you,/).first()).toBeVisible();

  // Correct one: the read value stays beside the correction.
  await list.getByRole("button", { name: "Edit PO number" }).click();
  await page
    .getByRole("textbox", { name: "Value of PO number" })
    .fill("PO-E2E-0001");
  await page.keyboard.press("Enter");
  await expect(list.getByText(/^Corrected by you,/)).toBeVisible();
  await expect(list.getByText(/^Read as: /)).toBeVisible();

  // Drop a line, then take it back: focus follows each press.
  await page.getByRole("button", { name: "Mark line 1 as not a line" }).click();
  await expect(
    page.getByRole("button", { name: "Restore line 1" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Restore line 1" }).click();
  await expect(
    page.getByRole("button", { name: "Mark line 1 as not a line" }),
  ).toBeFocused();

  // Restore leaves focus on its line: a press on the next field's Confirm
  // starts the walk, and from there focus leads.
  const start = list
    .getByRole("button", { name: /^Confirm (?!the document)/ })
    .first();
  const started = (await start.getAttribute("aria-label")) ?? "";
  await start.click();
  await decideTheRest(page, started);
  await expect(page.getByText(/will be confirmed as read\.$/)).toBeVisible();
  await checkPage(page);
  await page.getByRole("button", { name: "Confirm the document" }).click();
  await expect(
    page.getByRole("heading", { name: "Confirmed by you" }),
  ).toBeFocused();
  await expect(
    page.getByText("No order has been made from it yet."),
  ).toBeVisible();

  // A reload shows the confirmed document, read only, with Reopen.
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Confirmed by you" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
  await checkPage(page);

  await page.getByRole("button", { name: "Reopen" }).click();
  await expect(
    page.getByRole("button", { name: "Edit PO number" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Confirmed by you" }),
  ).toHaveCount(0);
});
