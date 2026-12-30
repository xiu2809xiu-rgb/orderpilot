import { expect, type Page } from "@playwright/test";

/**
 * How many px of the page are out of sight. The app scrolls its `main`, the
 * sign-in page its document. A page follows a new window only in the next drawn
 * frame, so it is measured after one.
 */
const outOfSight = (page: Page) =>
  page.evaluate(async () => {
    await new Promise((drawn) => {
      requestAnimationFrame(() => requestAnimationFrame(drawn));
    });
    const main = document.querySelector("main");
    return Math.max(
      main ? main.scrollHeight - main.clientHeight : 0,
      document.documentElement.scrollHeight - window.innerHeight,
    );
  });

/**
 * Makes the window as tall as the page. A list that takes a share of the window
 * grows with it, so once may not do.
 */
export async function showWholePage(page: Page): Promise<void> {
  for (let turn = 0; turn < 20; turn++) {
    const size = page.viewportSize();
    const hidden = await outOfSight(page);
    if (!size || hidden <= 0) return;
    await page.setViewportSize({ ...size, height: size.height + hidden });
  }
  expect(await outOfSight(page), "px of the page still out of sight").toBe(0);
}
