import type { PointerEvent } from "react";

/**
 * The width of the words as they are drawn. `scrollWidth` is a whole number, so
 * a name cut by less than a pixel measured as one that fits.
 */
function widthOfWords(element: HTMLElement): number {
  const words = document.createRange();
  words.selectNodeContents(element);
  return words.getBoundingClientRect().width;
}

/**
 * Shows the whole text in the browser's own tooltip, but only when the text is
 * cut off with an ellipsis: a tooltip that repeats a name a person can read is
 * noise. For `onPointerEnter` of an element with `truncate`.
 */
export function titleWhenCut(event: PointerEvent<HTMLElement>): void {
  const element = event.currentTarget;
  if (widthOfWords(element) > element.getBoundingClientRect().width) {
    element.title = element.textContent;
  } else {
    element.removeAttribute("title");
  }
}
