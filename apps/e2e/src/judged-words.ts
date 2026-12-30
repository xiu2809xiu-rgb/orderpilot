import type { JSHandle, Page } from "@playwright/test";

/**
 * The elements in `inside` with words of their own, in sight or a scroll away.
 * axe owes an answer on each, so what it never judges is left out: a sign with
 * no letter or digit, words for a screen reader alone, and what cannot be used
 * now. So is what an open dialog keeps from everybody, which Radix marks.
 */
export function wordsIn(
  page: Page,
  inside: string,
): Promise<JSHandle<Set<Element | null>>> {
  return page.evaluateHandle((part) => {
    const drawn = { opacityProperty: true, visibilityProperty: true };
    const off = ":disabled, [aria-disabled='true']";
    const isForScreenReaders = (el: Element) => {
      for (let at: Element | null = el; at; at = at.parentElement) {
        if (getComputedStyle(at).clipPath === "inset(50%)") return true;
      }
      return false;
    };
    const counts = (el: Element) =>
      el.closest(part) &&
      !el.closest(`[data-aria-hidden='true'], [inert], ${off}`) &&
      !el.closest("label")?.control?.matches(off) &&
      el.checkVisibility(drawn) &&
      !isForScreenReaders(el);

    const found = new Set<Element | null>();
    const texts = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    while (texts.nextNode()) {
      const { parentElement: el, nodeValue: words } = texts.currentNode;
      if (el && words && /[\p{L}\p{N}]/u.test(words) && counts(el)) {
        found.add(el);
      }
    }
    return found;
  }, inside);
}

/**
 * The words that nothing was said of, less those that have gone meanwhile, such
 * as a message whose time was up.
 */
export function withoutAnswer(
  words: JSHandle<Set<Element | null>>,
  answered: readonly string[],
): Promise<string[]> {
  return words.evaluate((found, selectors) => {
    for (const name of selectors) found.delete(document.querySelector(name));
    return [...found]
      .filter((el) => el !== null)
      .filter((el) => el.checkVisibility({ opacityProperty: true }))
      .map((el) => {
        const name = `<${el.tagName.toLowerCase()} class="${el.getAttribute("class") ?? ""}">`;
        return `${name} "${el.textContent.trim().slice(0, 60)}"`;
      });
  }, answered);
}
