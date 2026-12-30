import type { Page } from "@playwright/test";
import { expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// What the stricter look at words (#737) changed on the screen: an order's
// documents and checks on a phone, the light over a row whose first cells stay
// in place, the field of the search window, and the words of an empty state.

type Role = Parameters<typeof signInAs>[1];

async function openPage(page: Page, role: Role, path: string) {
  await signInAs(page, role);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await untilQuiet(page);
}

const SIZES = [
  { size: "1440", use: { viewport: { width: 1440, height: 1000 } } },
  {
    size: "390",
    use: {
      viewport: { width: 390, height: 1400 },
      hasTouch: true,
      isMobile: true,
    },
  },
];

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    test("the documents of an order", async ({ page, picture }) => {
      // A part that is taller than the window would come out cut off.
      await page.setViewportSize({ ...use.viewport, height: 2600 });
      await openPage(page, "SUPPORT", "/orders/SO-0006?tab=documents");
      await picture(`words-documents-${size}`, page.getByRole("tabpanel"));
    });

    test("a check of an order", async ({ page, picture }) => {
      await openPage(page, "SUPPORT", "/orders/SO-0006?tab=checks");
      const check = page.locator(".od-check").first();
      await check.getByRole("button", { name: "Details" }).click();
      const table = check.getByRole("region", { name: /, side by side$/ });
      await expect(table).toBeVisible();
      // Away from the row that opened under the pointer.
      await page.mouse.move(0, 0);
      await picture(`words-check-${size}`, check);
    });

    test("a long search", async ({ page, picture }) => {
      await openPage(page, "SUPPORT", "/orders");
      await page.keyboard.press("Control+K");
      const palette = page.getByRole("dialog", { name: "Command palette" });
      await palette
        .getByRole("combobox")
        .fill(
          "the packing list of SO-0006 that differs from the customer's PO",
        );
      await untilQuiet(page);
      await picture(`words-search-${size}`, palette);
    });

    test("an empty state", async ({ page, picture }) => {
      await openPage(page, "MANAGEMENT", "/workflows/reminders");
      await expect(page.getByText("No reminders")).toBeVisible();
      await picture(`words-empty-${size}`);
    });
  });
}

test.describe("under the pointer", () => {
  test.use({ viewport: { width: 1440, height: 700 } });

  test("a row of the list, and one that is ticked", async ({
    page,
    picture,
  }) => {
    await openPage(page, "SUPPORT", "/orders?source=sample");
    const rows = page.locator("main tbody tr");
    await rows.nth(1).getByRole("checkbox").click();
    await rows.nth(3).getByRole("cell").nth(4).hover();
    await picture("words-rows-1440");
  });

  test("a row of the role matrix", async ({ page, picture }) => {
    await openPage(page, "SYSTEM_ADMIN", "/governance");
    const matrix = page.getByRole("region", { name: "Permissions by role" });
    await matrix.getByRole("row").nth(3).getByRole("cell").nth(4).hover();
    await picture("words-matrix-1440");
  });
});
