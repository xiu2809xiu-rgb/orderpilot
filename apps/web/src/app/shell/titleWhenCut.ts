import type { PointerEvent } from "react";

/**
 * Shows the whole text in the browser's own tooltip, but only when the text is
 * cut off with an ellipsis: a tooltip that repeats a name a person can read is
 * noise. For `onPointerEnter` of an element with `truncate`.
 */
export function titleWhenCut(event: PointerEvent<HTMLElement>): void {
  const element = event.currentTarget;
  if (element.scrollWidth > element.clientWidth) {
    element.title = element.textContent;
  } else {
    element.removeAttribute("title");
  }
}
