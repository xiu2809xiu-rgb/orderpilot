import type { Locator } from "@playwright/test";

/** Layout is worked out in parts of a pixel. */
const SAME = 1;

/**
 * Whether only a part of the words can be seen, because a box round them cuts
 * off what does not fit. The words themselves are measured: the element that
 * holds them may be an inline one, whose `scrollWidth` and `clientWidth` are
 * both 0, so a comparison of those two can never fail.
 */
export const wordsAreCut = (words: Locator): Promise<boolean> =>
  words.evaluate((el, same) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const { left, right } = range.getBoundingClientRect();
    for (let box: Element | null = el; box; box = box.parentElement) {
      if (getComputedStyle(box).overflowX === "visible") continue;
      const edge = box.getBoundingClientRect();
      if (left < edge.left - same || right > edge.right + same) return true;
    }
    return false;
  }, SAME);
