import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, signInAs, test } from "../src/index.js";

// Issue #436: `main` is the one box that scrolls the page. While a loading
// shape taller than the screen fills it, it scrolls and holds nothing that
// takes Tab, so no key could move it (WCAG 2.1.1). It is a tab stop exactly
// while it overflows and holds no tab stop of its own. jsdom has no layout,
// so the unit tests (useScrollerStop.test.tsx, holdsTabStop.test.tsx) stand
// the sizes in; this spec asks a real browser.
//
// axe's `scrollable-region-focusable` only speaks when the scroll box holds
// text or a picture, so on a page of empty shapes it says nothing while the
// fault is the same. The attribute and the keys are the proof here, and axe
// is checked on the one wait where it does speak (Upload's).
//
// A page's data is held back by a route handler, so its loading shape stays
// on screen, and is let through at the end.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

/** Tab presses before the walk gives up: the bar and the panel come first. */
const MOST_TABS = 60;

/** Holds back every request matching the pattern until `release` is called. */
async function holdBack(
  page: Page,
  pattern: string,
): Promise<{ release: () => void }> {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    await held;
    await route.continue();
  });
  return { release };
}

const main = (page: Page) => page.locator("#main");

/** Presses Tab until `main` has the focus, as a person does. Fails if it never does. */
async function tabToMain(page: Page): Promise<number> {
  for (let presses = 1; presses <= MOST_TABS; presses += 1) {
    await page.keyboard.press("Tab");
    const onMain = await page.evaluate(
      () => document.activeElement?.id === "main",
    );
    if (onMain) return presses;
  }
  throw new Error(
    `${String(MOST_TABS)} presses of Tab never reached #main: it is not in the tab order.`,
  );
}

test.describe("The page's scroller is reachable by keyboard", () => {
  test("Insights while it loads: a tab stop that PageDown scrolls, and none once it has loaded", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await signInAs(page, "MANAGEMENT");
    const { release } = await holdBack(page, "**/api/v1/insights/kpis*");
    try {
      await page.goto("/insights");
      // The loading shape is 1,610 px tall at this size and holds no tab stop.
      await expect
        .poll(() =>
          main(page).evaluate((el) => el.scrollHeight - el.clientHeight),
        )
        .toBeGreaterThan(0);
      await expect(main(page)).toHaveAttribute("tabindex", "0");

      await tabToMain(page);
      await expect(main(page)).toBeFocused();
      // A person who tabbed here sees where they are.
      await expect(main(page)).toHaveAttribute("data-tab-focus", "");
      // Asked until it settles: under reduced motion every change runs as a
      // 0.01 ms transition, and a reading in its first frame is the old width.
      await expect
        .poll(() =>
          main(page).evaluate((el) => {
            const css = getComputedStyle(el);
            return { style: css.outlineStyle, width: css.outlineWidth };
          }),
        )
        .toEqual({ style: "solid", width: "2px" });

      await page.keyboard.press("PageDown");
      await expect
        .poll(() => main(page).evaluate((el) => el.scrollTop))
        .toBeGreaterThan(0);
    } finally {
      release();
    }

    // The data is let through: the page has its own tab stops, so `main`
    // gives its stop up, and the focus stays where it was.
    await expect(main(page)).toHaveAttribute("tabindex", "-1");
    await expect(main(page)).toBeFocused();
  });

  test("Upload while the demo document loads: axe finds no unfocusable scroll box", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await signInAs(page, "SUPPORT");
    const { release } = await holdBack(
      page,
      "**/demo-documents/po-boxed-so-0102.json",
    );
    try {
      await page.goto("/upload");
      await page
        .getByRole("button", { name: "Use the demo purchase order" })
        .click();
      await expect(page.getByText("Loading the demo document")).toBeVisible();
      // The check means nothing unless the box scrolls while the wait shows.
      await expect
        .poll(() =>
          main(page).evaluate((el) => el.scrollHeight - el.clientHeight),
        )
        .toBeGreaterThan(0);
      // The hook writes in the frame after it sees the overflow: axe must not
      // look in between, or it would report the page's own fix as the fault.
      await expect(main(page)).toHaveAttribute("tabindex", "0");

      const { violations } = await new AxeBuilder({ page })
        .withRules(["scrollable-region-focusable"])
        .analyze();
      expect(
        violations.map(({ id, nodes }) => ({
          id,
          targets: nodes.map((node) => node.target.join(" ")),
        })),
      ).toEqual([]);
    } finally {
      release();
    }
  });

  test("a loaded list page at 1440 wide leaves main out of the tab order", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await signInAs(page, "SUPPORT");
    await page.goto("/orders");
    await expect(
      page.getByRole("heading", { level: 1, name: "Orders" }),
    ).toBeVisible();
    // The list's own filters and links are tab stops, so `main` adds none.
    await expect(main(page).locator("a[href], button").first()).toBeVisible();
    await expect(main(page)).toHaveAttribute("tabindex", "-1");
    // Two frames later it still is: nothing worked it out the other way.
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await expect(main(page)).toHaveAttribute("tabindex", "-1");
  });
});
