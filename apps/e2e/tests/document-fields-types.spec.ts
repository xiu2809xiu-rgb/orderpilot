import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { checkPage, expect, signInAs, test } from "../src/index.js";

// A-2 (#65, ADR 0096): the fields of a packing list are read once Support
// decides its type. The demo packing list with the planted mismatch (line 1
// packs 108 where its PO says 120) is sent under a name that says nothing of
// its kind. Support sees its type as a draft, confirms it, sees the fields by
// the packing list's own names and the note that it prints no prices, decides
// what needs a person, confirms the document, reloads and sees it read only.
// The PI of a single line (pi-so-0051) walks the same way, and its amount due now
// and balance are decided by a person whatever their confidence. The packing list
// is one upload of the stored Support session's 10 an hour, and the PI walk signs
// in afresh, so it counts against a limit of its own.

const DEMO_DIR = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents",
);
const DEMO_PDF = path.join(DEMO_DIR, "pl-so-0041-mismatch.pdf");
const DEMO_PI = path.join(DEMO_DIR, "pi-so-0051.pdf");

/** What to type for a field that has no Confirm, by the words of its name. */
function typedFor(label: string): string {
  if (label.includes("date") || label.includes("valid until")) {
    return "2026-12-01";
  }
  // First, so that "edit total quantity" throws here and is never typed as an amount.
  // A typed quantity would not match the total, and the sums would stay unchecked.
  if (label.includes("quantity")) {
    throw new Error(`The demo packing list needs no typed quantity: ${label}`);
  }
  if (/amount|balance|total|price/.test(label)) return "10.00";
  return "Checked by a person";
}

/**
 * Decides every field that still needs a person, following focus the way a
 * keyboard user does: after each answer focus lands on the next field's
 * Confirm, or its Edit when the value has to be typed, and after the last one
 * Confirm the document can be used. `pressed` is the name of the button
 * pressed just before the walk.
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

test("a packing list is read after Support confirms its type, and its fields are decided, confirmed and read only after a reload", async ({
  page,
}) => {
  const original = await readFile(DEMO_PDF);
  await signInAs(page, "SUPPORT");
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles({
    name: "delivery note 0042.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.concat([
      original,
      Buffer.from(`\n% end-to-end fields types ${randomUUID()}\n`),
    ]),
  });
  await page
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
  await page.getByRole("button", { name: "Read with Spark" }).click();

  // The type is a draft, and its fields wait for a person's word.
  await expect(
    page.getByRole("heading", { name: "Document type" }),
  ).toBeVisible({ timeout: 30_000 });
  const typeCard = page.getByRole("region", { name: "Document type" });
  await expect(
    typeCard.getByText("Packing list", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "OrderPilot reads its fields once you decide it is a packing list.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("group", { name: "Fields found" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Confirm the document" }),
  ).toBeDisabled();

  // Confirm type starts the reading, and the page follows it.
  await typeCard.getByRole("button", { name: "Confirm type" }).click();
  const list = page.getByRole("group", { name: "Fields found" });
  await expect(list).toBeVisible({ timeout: 30_000 });
  // Each field's name, page, value and confidence make one button's name.
  await expect(
    list.getByRole("button", {
      name: /^Packing list number \(Page 1\) PL-0041 /,
    }),
  ).toBeVisible();
  await expect(
    list.getByRole("button", { name: /^Total quantity \(Page 1\) 142 / }),
  ).toBeVisible();
  await expect(
    page.getByText("A packing list prints no prices, so none are read."),
  ).toBeVisible();
  // The planted quantity: what was packed on line 1.
  await expect(
    list.getByRole("button", { name: /^Quantity \(Line 1, Page 1\) 108 / }),
  ).toBeVisible();
  await expect(list.getByRole("button", { name: /^Unit price/ })).toHaveCount(
    0,
  );

  // Decide what needs a person, then confirm the document.
  const start = list
    .getByRole("button", { name: /^Confirm (?!the document)/ })
    .first();
  const started = (await start.getAttribute("aria-label")) ?? "";
  await start.click();
  await decideTheRest(page, started);
  await page.getByRole("button", { name: "Confirm the document" }).click();
  await expect(
    page.getByRole("heading", { name: "Confirmed by you" }),
  ).toBeFocused();

  // A reload shows it confirmed and read only, in each colour scheme from a fresh load.
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Confirmed by you" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
    await checkPage(page);
  }
});

test("a PI is read after Support confirms its type, its amount due and balance are decided by a person, and it is confirmed and read only after a reload", async ({
  page,
}) => {
  const original = await readFile(DEMO_PI);
  // A fresh sign-in has its own limit of uploads, so the PI walk, and a retry of it,
  // never take from the 10 an hour that the stored Support session's specs share.
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles({
    name: "scan 0043.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.concat([
      original,
      Buffer.from(`\n% end-to-end fields types pi ${randomUUID()}\n`),
    ]),
  });
  await page
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
  await page.getByRole("button", { name: "Read with Spark" }).click();

  await expect(
    page.getByRole("heading", { name: "Document type" }),
  ).toBeVisible({ timeout: 30_000 });
  const typeCard = page.getByRole("region", { name: "Document type" });
  await expect(
    typeCard.getByText("Proforma invoice", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "OrderPilot reads its fields once you decide it is a proforma invoice.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("group", { name: "Fields found" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Confirm the document" }),
  ).toBeDisabled();

  await typeCard.getByRole("button", { name: "Confirm type" }).click();
  const list = page.getByRole("group", { name: "Fields found" });
  await expect(list).toBeVisible({ timeout: 30_000 });
  // Each field's name, page, value and confidence make one button's name.
  await expect(
    list.getByRole("button", {
      name: /^PI number \(Page 1\) PI-20261023-0002 /,
    }),
  ).toBeVisible();
  await expect(
    list.getByRole("button", { name: /^Amount due now \(Page 1\) / }),
  ).toBeVisible();
  await expect(
    list.getByRole("button", { name: /^Balance \(Page 1\) / }),
  ).toBeVisible();
  // No bank detail is a field, though the page prints a payment box.
  await expect(
    list.getByRole("button", { name: /^(Bank|Beneficiary|Account|SWIFT)/i }),
  ).toHaveCount(0);

  // Confirm the document waits for each due amount to be decided.
  const confirmDocument = page.getByRole("button", {
    name: "Confirm the document",
  });
  await expect(confirmDocument).toBeDisabled();
  const start = list
    .getByRole("button", { name: /^Confirm (?!the document)/ })
    .first();
  const started = (await start.getAttribute("aria-label")) ?? "";
  await start.click();
  await decideTheRest(page, started);
  await confirmDocument.click();
  await expect(
    page.getByRole("heading", { name: "Confirmed by you" }),
  ).toBeFocused();

  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Confirmed by you" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
    await checkPage(page);
  }
});
