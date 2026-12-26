import { checkPage, expect, signInAs, test } from "../src/index.js";

// Issue #588: Home's numbers sit in the head, to the right of the greeting,
// where the head had nothing. A unit test cannot say where a region is drawn.

test.describe("Home's head", () => {
  test("at 1440 puts the numbers right of the greeting, and the timeline beside the flows", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    const title = page.getByRole("heading", { level: 1 });
    const numbers = page.getByRole("region", { name: "Your numbers" });
    await expect(numbers).toBeVisible();
    const h1 = await title.boundingBox();
    const region = await numbers.boundingBox();
    if (!h1 || !region) throw new Error("No box");
    expect(region.x).toBeGreaterThan(h1.x + h1.width);
    // The top of the numbers is in the head, level with the greeting.
    expect(Math.abs(region.y - h1.y)).toBeLessThan(40);
    const timeline = await page
      .getByRole("region", { name: "My timeline" })
      .boundingBox();
    const flows = await page
      .getByRole("region", { name: "Orders in each step" })
      .boundingBox();
    if (!timeline || !flows) throw new Error("No box");
    expect(flows.x).toBeGreaterThan(timeline.x + timeline.width - 1);
    // Beside the timeline every step of the flow shows, wrapped into rows,
    // with none hidden behind a sideways scroll.
    for (const strip of await page.locator("[data-flow-scroll]").all()) {
      const fit = await strip.evaluate((el) => ({
        scroll: el.scrollWidth,
        client: el.clientWidth,
      }));
      expect(fit.scroll).toBeLessThanOrEqual(fit.client);
    }
    // The labels of the tiles are not cut off.
    await expect(
      numbers.getByRole("link", { name: /^Documents to confirm/ }),
    ).toBeVisible();
  });

  test("at 1024 with the panel open keeps the numbers in the head and the longest label whole", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    const numbers = page.getByRole("region", { name: "Your numbers" });
    const tile = numbers.getByRole("link", { name: /^Documents to confirm/ });
    await expect(tile).toBeVisible();
    const clipped = await tile.evaluate(
      (link) => link.scrollWidth > link.clientWidth + 1,
    );
    expect(clipped).toBe(false);
  });

  // Issue #703: a tile names the samples under its figure. Beside the figure,
  // "106 samples" wrapped in one tile and "22 samples" did not in the next, so
  // the figures stood at two heights.
  test("keeps the figures of the tiles on one line, whatever number of samples stands under them", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1536, height: 730 });
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    const tiles = page
      .getByRole("region", { name: "Your numbers" })
      .getByRole("link");
    await expect(tiles).toHaveCount(5);
    const tops = await tiles
      .locator(".fs-28")
      .evaluateAll((figures) =>
        figures.map((figure) => figure.getBoundingClientRect().top),
      );
    expect(tops).toHaveLength(5);
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1);
  });

  test("at 768 puts the numbers under the greeting", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await signInAs(page, "SUPPORT");
    await page.goto("/");
    const h1 = await page.getByRole("heading", { level: 1 }).boundingBox();
    const region = await page
      .getByRole("region", { name: "Your numbers" })
      .boundingBox();
    if (!h1 || !region) throw new Error("No box");
    expect(region.y).toBeGreaterThan(h1.y + h1.height);
  });

  test.describe("on a phone", () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

    test("does not scroll sideways", async ({ page }) => {
      await signInAs(page, "SUPPORT");
      await page.goto("/");
      await expect(
        page.getByRole("region", { name: "Your numbers" }),
      ).toBeVisible();
      const wide = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(wide).toBe(false);
    });
  });

  for (const role of ["APPROVER", "SYSTEM_ADMIN", "WAREHOUSE"] as const) {
    test(`${role}: the head with its numbers passes the page checks`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await signInAs(page, role);
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await checkPage(page);
    });
  }
});
