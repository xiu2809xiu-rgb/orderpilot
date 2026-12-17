import { expect, signInAs, SIZES, test } from "../src/index.js";

// Layout pass 1, part A (issue #541). jsdom has no layout, so this is measured
// in a browser: "Synthetic demo data" is part of the page, after the content,
// so it never covers the last row, and a fill list page still scrolls once.

test.describe("The Synthetic demo data line", () => {
  for (const size of SIZES) {
    test(`${String(size.width)}x${String(size.height)}: it is after the content and covers no row`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await signInAs(page, "SUPPORT");
      await page.goto("/master-data/customers");
      await expect(page.locator("main tbody tr").first()).toBeVisible();
      const mark = page.getByTestId("demo-mark");
      await expect(mark).toBeAttached();
      // The line is in the page's own scroll, not beside it.
      await expect(page.locator("main").getByTestId("demo-mark")).toHaveCount(
        1,
      );
      // The table may scroll inside the page: bring its last row to the end first.
      await page.locator("main tbody tr").last().scrollIntoViewIfNeeded();
      await page.locator("main").evaluate((main) => {
        main.scrollTop = main.scrollHeight;
      });
      await expect(mark).toBeInViewport({ ratio: 1 });
      // Nothing is drawn over the line: a sticky or floating bar there would take the hit.
      const covered = await page.evaluate(() => {
        const mark = document.querySelector('[data-testid="demo-mark"]');
        if (!mark) return null;
        const box = mark.getBoundingClientRect();
        const top = document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        );
        return !(top === mark || mark.contains(top));
      });
      expect(covered, "the line is on the page").not.toBeNull();
      expect(covered, "something is drawn over the line").toBe(false);
      const gap = await page.evaluate(() => {
        const mark = document.querySelector('[data-testid="demo-mark"]');
        const rows = [...document.querySelectorAll("main tbody tr")];
        const last = rows[rows.length - 1];
        if (!mark || !last) return null;
        return (
          mark.getBoundingClientRect().top - last.getBoundingClientRect().bottom
        );
      });
      // A row that sat under the line would give a negative gap.
      expect(gap, "there is a last row and a line").not.toBeNull();
      expect(gap ?? -1).toBeGreaterThanOrEqual(0);
    });
  }

  // A fill list page must not grow a second scroll beside its own: main scrolls
  // once, and its end is the line.
  test("Orders: the line is the end of the one scroll", async ({ page }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/orders?source=sample");
    await expect(page.locator("main tbody tr").first()).toBeVisible();
    const mark = page.getByTestId("demo-mark");
    await expect(mark).toBeAttached();
    await page.locator("main").evaluate((main) => {
      main.scrollTop = main.scrollHeight;
    });
    await expect(mark).toBeInViewport({ ratio: 1 });
    const slack = await page.locator("main").evaluate((main) => {
      const mark = document.querySelector('[data-testid="demo-mark"]');
      if (!mark) return null;
      return (
        main.getBoundingClientRect().bottom -
        mark.getBoundingClientRect().bottom
      );
    });
    // The line ends the page, inside the gutter's 24 px at the bottom.
    expect(slack).not.toBeNull();
    expect(slack ?? -1).toBeGreaterThanOrEqual(0);
    expect(slack ?? 99).toBeLessThanOrEqual(32);
  });
});
