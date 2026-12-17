import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, signInAs, test } from "../src/index.js";

// #73 and step 7 of #486: the review page of a person's own document in the
// states the happy path never meets. Each test uploads a demo PDF under another
// name (with a comment after the end marker, so the server has not seen the
// bytes), and uses base records only. The fields route is answered by the
// browser's own routing where a test needs a failure or an empty list.

const DEMO_PDF = path.resolve(
  import.meta.dirname,
  "../../web/public/demo-documents/po-table-so-0115.pdf",
);
const FIELDS_ROUTE = "**/api/v1/documents/*/fields";

/** Support sends a fresh copy of the demo PDF, says it is synthetic, and presses Read. */
async function sendOwnPdf(page: Page) {
  const original = await readFile(DEMO_PDF);
  await signInAs(page, "SUPPORT");
  await page.goto("/upload");
  await page.locator('input[type="file"]').setInputFiles({
    name: "customer order \u2013 states.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.concat([
      original,
      Buffer.from(`\n% end-to-end run ${randomUUID()}\n`),
    ]),
  });
  await page
    .getByRole("radio", { name: "Synthetic demo data: I made this file" })
    .click();
  await page.getByRole("button", { name: "Read with Spark" }).click();
}

test("the keyboard alone lights the box of a field on the page", async ({
  page,
}) => {
  await sendOwnPdf(page);
  const fields = page.getByRole("group", { name: "Fields found" });
  await expect(fields).toBeVisible({ timeout: 30_000 });
  const row = fields.getByRole("button", { name: /^PO number/ });
  const box = page.getByRole("button", {
    name: "PO number: PO-BD-4898",
    exact: true,
  });
  await expect(box).toBeVisible({ timeout: 30_000 });
  await expect(box).not.toHaveAttribute("data-selected", "true");
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(box).toHaveAttribute("data-selected", "true");
  await expect(row).toHaveAttribute("aria-pressed", "true");
});

test("a failed fields read shows the alert, a copyable trace id and Try again, which recovers", async ({
  page,
}) => {
  let failing = true;
  await page.route(FIELDS_ROUTE, async (route) => {
    if (!failing) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({
        error: {
          code: "INTERNAL_ERROR",
          message: "The fields could not be read.",
          details: null,
          traceId: "e2e-trace-fields-500",
        },
      }),
    });
  });
  await sendOwnPdf(page);
  await expect(page.getByText("Could not load the fields")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("e2e-trace-fields-500")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /copy trace id/i }),
  ).toBeVisible();
  failing = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("group", { name: "Fields found" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Could not load the fields")).toHaveCount(0);
});

test("a list with no fields shows the empty state", async ({ page }) => {
  await page.route(FIELDS_ROUTE, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { data: { fields: unknown[] } };
    body.data.fields = [];
    await route.fulfill({ response, json: body });
  });
  await sendOwnPdf(page);
  await expect(page.getByText("No fields were found")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("group", { name: "Fields found" })).toHaveCount(
    0,
  );
});

test("a role that may not upload sees the refusal page on /upload", async ({
  page,
}) => {
  await signInAs(page, "WAREHOUSE");
  await page.goto("/upload");
  await expect(
    page.getByText("Uploading documents is for Support"),
  ).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
});
