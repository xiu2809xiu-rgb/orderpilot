import type { Page } from "@playwright/test";
import { expect, signInAs, SIZES, test } from "../src/index.js";

// Layout pass 1, part A (issue #541). jsdom has no layout, so this is measured
// in a browser: "Synthetic demo data" is part of the page, after the content,
// so it never covers the last row, and a fill list page still scrolls once.

/**
 * Waits for the records. A loading table draws placeholder rows, which are
 * swapped out under a test that measures or scrolls them; only a record's row
 * holds a link.
 */
async function recordsAreIn(page: Page): Promise<void> {
  await expect(page.locator("main tbody a").first()).toBeVisible();
}

test.describe("The Synthetic demo data line", () => {
  for (const size of SIZES) {
    test(`${String(size.width)}x${String(size.height)}: it is after the content and covers no row`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await signInAs(page, "SUPPORT");
      await page.goto("/master-data/customers");
      await recordsAreIn(page);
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
    await recordsAreIn(page);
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

/**
 * Where the title starts, and where the card or table frame around the first
 * match of `inside` starts. The space a letter has on its own left is pulled
 * out of the heading (optical.css), so that pull is taken off again here.
 */
async function leftEdges(
  page: Page,
  inside: string,
): Promise<{ title: number; frame: number } | null> {
  return page.evaluate((selector) => {
    const title = document.querySelector("main h1");
    let frame: Element | null = null;
    // The outermost box with a drawn left edge: a table may have a frame of its
    // own inside a card, and the card is what lines up with the title.
    for (
      let el = document.querySelector(selector);
      el && el.tagName !== "MAIN";
      el = el.parentElement
    ) {
      if (parseFloat(getComputedStyle(el).borderLeftWidth) > 0) frame = el;
    }
    if (!title || !frame) return null;
    return {
      title:
        title.getBoundingClientRect().left -
        parseFloat(getComputedStyle(title).marginLeft),
      frame: frame.getBoundingClientRect().left,
    };
  }, inside);
}

// Richie's answer of 26 Dec 2026 to "which edge" (issue #541, criterion 4): the
// title starts where the cards and the table frames start. The text inside a
// card sits further in, by the card's own padding.
test.describe("One left edge", () => {
  const CARD = "main .dx-card, main [data-slot='card']";
  for (const { name, path, inside } of [
    { name: "Orders", path: "/orders?source=sample", inside: "main tbody" },
    {
      name: "Customers",
      path: "/master-data/customers",
      inside: "main tbody",
    },
    { name: "An item", path: "/master-data/items/I-0001", inside: CARD },
    { name: "An order", path: null, inside: CARD },
  ]) {
    test(`${name}: the title starts where the frame below it starts`, async ({
      page,
    }) => {
      await signInAs(page, "SUPPORT");
      if (path) {
        await page.goto(path);
      } else {
        await page.goto("/orders?source=sample");
        await page.locator("main tbody a[href^='/orders/']").first().click();
        await expect(page).toHaveURL(/\/orders\/[^/?]+/);
      }
      // Polled: the title is drawn before the card under it on a slow load.
      await expect
        .poll(async () => {
          const edges = await leftEdges(page, inside);
          return edges
            ? Math.abs(edges.title - edges.frame) <= 1 || edges
            : "no title or no frame yet";
        })
        .toBe(true);
    });
  }
});
