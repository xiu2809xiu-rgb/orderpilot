import { expect, signInAs } from "../src/index.js";
import { test } from "../src/picture.js";

// The page that says OrderPilot cannot be reached (#706), as a person who
// opens an address while the server is away meets it: when it appears, while
// it tries again, and when that did not work either.

for (const { size, viewport } of [
  { size: "1440", viewport: { width: 1440, height: 900 } },
  { size: "390", viewport: { width: 390, height: 844 } },
]) {
  test.describe(size, () => {
    test.use({ viewport });

    test("the page", async ({ page, picture }) => {
      await signInAs(page, "SUPPORT");
      await page.route("**/api/v1/auth/**", (route) => route.abort());
      await page.goto("/orders");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "OrderPilot cannot be reached",
        { timeout: 20_000 },
      );
      await picture(`unreachable-1-opened-${size}`);

      await page.getByRole("button", { name: "Try again" }).click();
      await expect(
        page.getByRole("button", { name: "Trying again" }),
      ).toBeVisible();
      await picture(`unreachable-2-trying-${size}`);

      await expect(page.locator("main").getByRole("status")).toContainText(
        "it still does not work",
        { timeout: 20_000 },
      );
      await picture(`unreachable-3-still-${size}`);
    });
  });
}
