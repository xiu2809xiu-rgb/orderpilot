import { expect, signInAs } from "../src/index.js";
import { PICTURE_SOURCE, test } from "../src/picture.js";

// The connectors page (P-20) as the System admin, on the source the stack was
// started with: the synthetic set, or the mock of Business Central.

for (const { size, viewport } of [
  { size: "1440", viewport: { width: 1440, height: 1300 } },
  { size: "390", viewport: { width: 390, height: 1600 } },
]) {
  test.describe(size, () => {
    test.use({ viewport });

    test("the connectors page", async ({ page, picture }) => {
      await signInAs(page, "SYSTEM_ADMIN");
      await page.goto("/connectors");
      await expect(page.getByText("Up", { exact: true })).toBeVisible();
      await expect(
        page.getByRole("table", {
          name: "Which records are read through this connector",
        }),
      ).toBeVisible();
      await picture(`connectors-${PICTURE_SOURCE}-${size}`);
    });
  });
}
