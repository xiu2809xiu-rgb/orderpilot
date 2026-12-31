import { expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

const VIEWPORTS = [
  {
    size: "1440x900",
    use: { viewport: { width: 1440, height: 900 } },
  },
  {
    size: "390x844",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
] as const;

const ROLES = [
  { role: "MANAGEMENT", name: "management" },
  { role: "AUDITOR", name: "auditor" },
] as const;

for (const { size, use } of VIEWPORTS) {
  test.describe(`Insights at ${size}`, () => {
    test.use(use);

    for (const { role, name } of ROLES) {
      test(`${name}: charts and table`, async ({ page, picture }) => {
        await signInAs(page, role);
        await page.goto("/insights");
        await expect(
          page.getByRole("heading", { level: 1, name: "Insights" }),
        ).toBeVisible();
        await expect(
          page.getByText("Missed target", { exact: true }).first(),
        ).toBeVisible();
        await expect(
          page.getByText("Last 12 weeks", { exact: true }).first(),
        ).toBeVisible();
        await untilQuiet(page);
        await picture(`insights-${name}-${size}-top`);

        await page
          .getByRole("heading", { name: "By hand against OrderPilot" })
          .scrollIntoViewIfNeeded();
        await untilQuiet(page);
        await picture(`insights-${name}-${size}-charts`);

        await page.getByRole("button", { name: "Show as a table" }).click();
        await expect(
          page.getByRole("table", { name: "The five measures" }),
        ).toBeVisible();
        await untilQuiet(page);
        await picture(`insights-${name}-${size}-table`);
        if (size === "390x844") {
          const tableRegion = page.getByRole("region", {
            name: "The five measures",
          });
          await tableRegion.evaluate((region) => {
            region.scrollLeft = region.scrollWidth;
          });
          await untilQuiet(page);
          await picture(`insights-${name}-${size}-table-right`);
        }
      });
    }
  });
}
