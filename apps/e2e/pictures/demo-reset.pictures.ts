import { startDemoFresh } from "../src/ended-sessions.js";
import { expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// What a visitor sees when the demo goes back to its sample data (#731): the
// page that was open, and the sign-in page, which says that it does so nightly.

for (const { at, use } of [
  { at: "1440", use: { viewport: { width: 1440, height: 900 } } },
  {
    at: "390",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
]) {
  test.describe(`a demo that started fresh, at ${at}`, () => {
    test.use(use);

    test("the page that was open", async ({ page, picture }) => {
      await signInAs(page, "SUPPORT");
      await page.goto("/orders/new");
      await untilQuiet(page);
      await startDemoFresh(page);
      await page.getByRole("combobox", { name: /^Customer$/ }).fill("C-0001");
      await expect(
        page.getByRole("dialog", { name: "The demo started fresh" }),
      ).toBeVisible();
      await untilQuiet(page);
      await picture(`demo-reset-dialog-${at}`);
    });

    test("the sign-in page", async ({ page, picture }) => {
      await startDemoFresh(page);
      await page.goto("/login");
      await expect(
        page.getByText("The demo starts fresh every night."),
      ).toBeVisible();
      await untilQuiet(page);
      await picture(`demo-reset-login-${at}`);
    });
  });
}
