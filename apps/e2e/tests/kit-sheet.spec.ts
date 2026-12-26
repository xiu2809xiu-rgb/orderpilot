import { expect, signInAs, test } from "../src/index.js";

// #695: the kit sheet reads the design tokens back from the page and measures
// them. A production build shortens the translucent ones to eight hex digits,
// and a development server does not, so only the built site shows whether the
// sheet can read what it finds. It once could not, and the page was an error.
test.describe("The kit sheet on the built site", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`measures every colour pair in the ${scheme} scheme`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await signInAs(page, "SUPPORT");
      await page.goto("/gallery/kit");
      await expect(
        page.getByRole("heading", { name: "Kit sheet", level: 1 }),
      ).toBeVisible();

      const colour = page.getByRole("region", { name: "Colour", exact: true });
      const pairs = colour.getByRole("listitem").filter({ hasText: " on --" });
      await expect(pairs).toHaveCount(10);
      await expect(
        pairs.filter({ hasText: "--foreground on --card" }).first(),
      ).toContainText(/\d+\.\d{2} to 1/);
      // A translucent token is described with how much of it shows.
      await expect(
        colour.getByText(/^#[\da-f]{6} at \d+%$/).first(),
      ).toBeVisible();
      // Every pair is readable, which the token test promises for the source.
      await expect(pairs.filter({ hasText: "Below 4.5 to 1" })).toHaveCount(0);
    });
  }
});
