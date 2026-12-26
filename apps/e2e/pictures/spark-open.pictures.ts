import type { Page } from "@playwright/test";
import { expect, signInAs } from "../src/index.js";
import { test } from "../src/picture.js";

// Spark's panel (#688): an answer with its sources, one with a button to open a
// place, one with neither, and the empty panel with its three suggestions.

/** Signs in afresh, so each picture's question has its own per-minute window. */
async function openSpark(page: Page) {
  await signInAs(page, "SUPPORT", { fresh: true });
  await page.goto("/");
  await page.getByRole("button", { name: "Spark", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Spark" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function ask(page: Page, question: string) {
  const dialog = await openSpark(page);
  await dialog.getByRole("textbox", { name: "Ask Spark" }).fill(question);
  await page.keyboard.press("Enter");
  return dialog;
}

for (const { size, viewport } of [
  { size: "1440", viewport: { width: 1440, height: 900 } },
  { size: "390", viewport: { width: 390, height: 844 } },
]) {
  test.describe(size, () => {
    test.use({ viewport });

    test("the empty panel", async ({ page, picture }) => {
      const dialog = await openSpark(page);
      await expect(
        dialog.getByRole("button", { name: "Open the orders page" }),
      ).toBeVisible();
      await picture(`spark-empty-${size}`);
    });

    test("an answer with sources", async ({ page, picture }) => {
      const dialog = await ask(page, "How many HP monitors do we have?");
      await expect(dialog.getByText("Sources Spark looked at")).toBeVisible();
      await picture(`spark-sources-${size}`);
    });

    test("an answer with a button", async ({ page, picture }) => {
      const dialog = await ask(page, "Open SO-0001, the checks");
      await expect(
        dialog.getByRole("link", { name: "Open order SO-0001, Checks" }),
      ).toBeVisible();
      await picture(`spark-button-${size}`);
    });

    test("an answer with neither", async ({ page, picture }) => {
      const dialog = await ask(page, "Tell me about the weather");
      await expect(
        dialog
          .getByRole("list", { name: "Conversation with Spark" })
          .getByText("Spark looked at no record for this answer."),
      ).toBeVisible();
      await picture(`spark-neither-${size}`);
    });
  });
}
