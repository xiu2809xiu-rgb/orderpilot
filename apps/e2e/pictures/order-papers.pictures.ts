import { expect, signInAs, untilQuiet } from "../src/index.js";
import { test } from "../src/picture.js";

// What an order says of its papers (#810): the Documents and Checks tabs of an
// order whose packing list differs (SO-0041), of one whose checks wait for an
// invoice and a late bill of lading (SO-0024), and of one with every paper in
// (SO-0007). Each tab whole, and once as the window opens on it. Then the head of
// the page: what is wrong with SO-0041 and SO-0069, that nothing is with
// SO-0060, and why nobody can confirm the fields of SO-0102. Last the row of
// tabs of an order whose checks only wait.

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

    for (const orderNo of ["SO-0041", "SO-0060", "SO-0069", "SO-0102"]) {
      test(`the head of ${orderNo}`, async ({ page, picture }) => {
        await signInAs(page, "SUPPORT");
        await page.goto(`/orders/${orderNo}`);
        await expect(
          page.getByRole("tablist", { name: "Order details" }),
        ).toBeVisible();
        await untilQuiet(page);
        await picture(`papers-${orderNo.toLowerCase()}-head-${size}`);
      });
    }

    test("the counts of an order whose checks only wait", async ({
      page,
      picture,
    }) => {
      // Said by the picture alone: every sample order has a price that differs
      // from the item catalogue, so none of them has checks that only wait.
      await page.route("**/api/v1/tracker/orders/SO-0024", async (asked) => {
        const answer = await asked.fetch();
        const order = (await answer.json()) as {
          data: { checks: { outcome: string }[] };
        };
        order.data.checks = order.data.checks.filter(
          ({ outcome }) => outcome === "pass" || outcome === "pending",
        );
        await asked.fulfill({ response: answer, json: order });
      });
      await signInAs(page, "SUPPORT");
      await page.goto("/orders/SO-0024?tab=documents");
      const tabs = page.getByRole("tablist", { name: "Order details" });
      await expect(
        tabs.getByRole("tab", { name: /^Checks\s*4$/ }),
      ).toBeVisible();
      await untilQuiet(page);
      await picture(`papers-only-waiting-${size}`, tabs);
    });
  });
}
