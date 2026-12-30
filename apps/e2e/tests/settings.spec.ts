import type { Page } from "@playwright/test";
import { checkPage, expect, signInAs, test, untilQuiet } from "../src/index.js";

// Settings (issue #724): the menu's card, the section beside it, and nothing
// that moves when a person goes from one section to the next. jsdom has no
// layout, so this is measured in a browser. Headless Chromium hides its scroll
// bars, and a bar that comes and goes is what moved the page: this file shows
// them, as a laptop with a mouse does.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const SECTIONS = [
  "Account",
  "Privacy",
  "Appearance",
  "AI assistant",
  "Keyboard shortcuts",
  "Help and words",
] as const;

/** Sub-pixel layout: half a pixel is the same place. */
const SAME = 0.5;

const menuOf = (page: Page) =>
  page.getByRole("navigation", { name: "Settings sections" });

/** Where the parts of the page stand, in window pixels, and whether it scrolls. */
function places(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("#main");
    const sheet = main?.querySelector(".dx-page");
    const title = sheet?.querySelector("h1");
    const menu = sheet?.querySelector("nav");
    const card = menu?.nextElementSibling?.querySelector(".dx-card");
    if (!main || !sheet || !title || !menu || !card) {
      throw new Error("The Settings page is not drawn.");
    }
    const box = (el: Element) => el.getBoundingClientRect();
    return {
      title: box(title).left,
      menu: box(menu).left,
      menuEnd: box(menu).right,
      card: box(card).left,
      cardEnd: box(card).right,
      pageEnd: box(sheet).right,
      scrolls: main.scrollHeight > main.clientHeight,
      bar: main.offsetWidth - main.clientWidth,
    };
  });
}

async function show(page: Page, section: (typeof SECTIONS)[number]) {
  const link = menuOf(page).getByRole("link", { name: section });
  await link.click();
  await expect(link).toHaveAttribute("aria-current", "page");
  await untilQuiet(page);
  return places(page);
}

test.describe("Settings", () => {
  for (const size of [
    { width: 1440, height: 900 },
    // Low, so that a section scrolls here as well.
    { width: 1920, height: 800 },
  ]) {
    test(`at ${String(size.width)} px nothing moves sideways from one section to the next, and each reaches the page's right edge`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await signInAs(page, "SUPPORT");
      await page.goto("/settings");
      const seen: [string, Awaited<ReturnType<typeof places>>][] = [];
      for (const section of SECTIONS) {
        seen.push([section, await show(page, section)]);
      }

      // Without these three the test would say nothing: a bar that takes room,
      // a section that needs it, and one that does not.
      const all = seen.map(([, at]) => at);
      expect(Math.max(...all.map(({ bar }) => bar))).toBeGreaterThan(0);
      expect(all.some(({ scrolls }) => scrolls)).toBe(true);
      expect(all.some(({ scrolls }) => !scrolls)).toBe(true);

      const [, first] = seen[0] ?? [];
      if (!first) throw new Error("No section was opened.");
      const moved = seen.flatMap(([section, at]) =>
        (["title", "menu", "card", "cardEnd"] as const)
          .filter((part) => Math.abs(at[part] - first[part]) > SAME)
          .map(
            (part) =>
              `${section}: ${part} at ${String(at[part])}, not ${String(first[part])}`,
          ),
      );
      expect(moved).toEqual([]);

      const short = seen
        .filter(([, at]) => Math.abs(at.pageEnd - at.cardEnd) > SAME)
        .map(
          ([section, at]) =>
            `${section} ends at ${String(at.cardEnd)}, the page at ${String(at.pageEnd)}`,
        );
      expect(short).toEqual([]);
      // The app's gap between two cards side by side.
      expect(first.card - first.menuEnd).toBeCloseTo(24, 0);
    });
  }

  test("the full list of what a role can do opens in place and passes the page checks", async ({
    page,
  }) => {
    await signInAs(page, "SUPPORT");
    await page.goto("/settings?section=account");
    const card = page.getByRole("region", { name: "What you can do" });
    const orders = card.getByRole("term").filter({ hasText: /^Orders$/ });
    await expect(card).toBeVisible();
    await expect(orders).toBeHidden();
    await card.getByText("The full list").click();
    await expect(orders).toBeVisible();
    await checkPage(page);
  });
});
