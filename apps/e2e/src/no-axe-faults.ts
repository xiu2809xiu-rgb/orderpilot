import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { WCAG_TAGS } from "./check-page.js";

/** The edges of a scrolling region, over all of it, and the ring of a press, over the whole window. */
const OVER_THE_WORDS = ".sr-edges, .click-pulse-layer";

/** What axe answers for words that something lies over, all of them or a part. */
const COVERED = /(?:overlapped|partially obscured) by another element/;

/**
 * The page passes the accessibility rules, with every word inside `inside`
 * judged. axe judges no contrast of words that something lies over: it calls
 * them "incomplete", which nobody would read. So the two layers that lie over
 * words on purpose are taken away first, and a last look makes sure that
 * nothing else does.
 */
export async function expectNoAxeFaults(
  page: Page,
  inside: string,
): Promise<void> {
  await page.addStyleTag({
    content: `${OVER_THE_WORDS} { display: none !important; }`,
  });
  const { violations } = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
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
      .filter(({ any }) => any.some(({ message }) => COVERED.test(message)))
      .map(({ html }) => html),
    "words with something over them, which axe does not judge",
  ).toEqual([]);
}
