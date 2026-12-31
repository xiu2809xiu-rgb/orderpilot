import { expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// What an order says of its papers (#810): the Documents and Checks tabs of an
// order whose packing list differs (SO-0041), of one whose checks wait for an
// invoice and a late bill of lading (SO-0024), and of one with every paper in
// (SO-0007). Each tab whole, and once as the window opens on it.

const ORDERS = ["SO-0024", "SO-0041", "SO-0007"] as const;

const SIZES = [
  { size: "1440", use: { viewport: { width: 1440, height: 900 } } },
  {
    size: "390",
    use: {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    },
  },
];

for (const { size, use } of SIZES) {
  test.describe(size, () => {
    test.use(use);

    for (const orderNo of ORDERS) {
      for (const tab of ["documents", "checks"]) {
        test(`the ${tab} of ${orderNo}`, async ({ page, picture }) => {
          await signInAs(page, "SUPPORT");
          await page.goto(`/orders/${orderNo}?tab=${tab}`);
          const panel = page.getByRole("tabpanel");
          await expect(panel).toBeVisible();
          await untilQuiet(page);
          const name = `papers-${orderNo.toLowerCase()}-${tab}`;
          await page
            .getByRole("tablist", { name: "Order details" })
            .evaluate((list) => {
              list.scrollIntoView({ block: "start" });
            });
          await picture(`${name}-window-${size}`);
          // A part that is taller than the window would come out cut off.
          await page.setViewportSize({ ...use.viewport, height: 3600 });
          await untilQuiet(page);
          await picture(`${name}-${size}`, panel);
        });
      }
    }
  });
}
