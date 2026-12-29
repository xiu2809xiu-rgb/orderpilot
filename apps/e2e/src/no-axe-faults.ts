import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";
import { WCAG_TAGS } from "./check-page.js";

/** The edges of a scrolling region, over all of it, and the ring of a press, over the whole window. */
const OVER_THE_WORDS = ".sr-edges, .click-pulse-layer";

/** What axe answers for words that something lies over, all of them or a part, or that are scrolled away. */
const NOT_JUDGED =
  /(?:overlapped|partially obscured) by another element|partially overlaps other elements/;

/**
 * How much of the page its own scroller keeps out of sight. The page follows a
 * new window only in the next drawn frame, so it is measured after one.
 */
const outOfSight = (page: Page) =>
  page.evaluate(async () => {
    await new Promise((drawn) => {
      requestAnimationFrame(() => requestAnimationFrame(drawn));
    });
    const main = document.querySelector("main");
    return main ? main.scrollHeight - main.clientHeight : 0;
  });

/** Makes the window as tall as the page. A list that takes a share of the window grows with it, so once may not do. */
async function showWholePage(page: Page): Promise<void> {
  for (let turn = 0; turn < 20; turn++) {
    const size = page.viewportSize();
    const hidden = await outOfSight(page);
    if (!size || hidden <= 0) return;
    await page.setViewportSize({ ...size, height: size.height + hidden });
  }
  expect(await outOfSight(page), "px of the page still out of sight").toBe(0);
}

/**
 * The page passes the accessibility rules, with every word inside `inside`
 * judged. axe judges no contrast of words that something lies over, nor of
 * words that the page's own scroller has out of sight: it calls them
 * "incomplete", which nobody would read. So the window grows to the whole page,
 * the two layers that lie over words on purpose are taken away, and a last look
 * makes sure that no word is left out. The pointer can rest on something
 * meanwhile, such as a row of a table: the light of that row takes contrast
 * from its words, which no still page shows.
 *
 * `menuOpen` says that a select or a menu is open. Radix hides the rest of the
 * page from a screen reader meanwhile, and axe objects that its buttons could
 * still take the keyboard's place, which it says of no open dialog. They could
 * not: the caller shows that Tab stays in the list.
 */
export async function expectNoAxeFaults(
  page: Page,
  inside: string,
  underThePointer?: Locator,
  { menuOpen = false }: { menuOpen?: boolean } = {},
): Promise<void> {
  const size = page.viewportSize();
  await showWholePage(page);
  // Not before: the page moves under the pointer while its window grows.
  await underThePointer?.hover();
  await page.addStyleTag({
    content: `${OVER_THE_WORDS} { display: none !important; }`,
  });
  const { violations } = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
    .disableRules(menuOpen ? ["aria-hidden-focus"] : [])
    .analyze();
  expect(
    violations.map(
      ({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(" ")}`,
    ),
  ).toEqual([]);
  const { incomplete } = await new AxeBuilder({ page })
    .include(inside)
    .withRules(["color-contrast"])
    .analyze();
  expect(
    incomplete
      .flatMap(({ nodes }) => nodes)
      .filter(({ any }) => any.some(({ message }) => NOT_JUDGED.test(message)))
      .map(({ html }) => html),
    "words that axe does not judge, because something lies over them",
  ).toEqual([]);
  if (size) await page.setViewportSize(size);
}
