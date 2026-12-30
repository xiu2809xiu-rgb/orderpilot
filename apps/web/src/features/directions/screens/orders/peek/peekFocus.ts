import { focusHeading } from "@/components/common/focusHeading";

/**
 * What opens the side peek wears `data-peek-opener` with its order's number: a
 * row's menu button and a board card's button. The peek has no trigger of its
 * own, so the dialog has nowhere to return focus to and leaves it at the top
 * of the page; this finds the control to give it back to.
 */
const PEEK_OPENER = "data-peek-opener";

/**
 * Puts focus back on the control that opens the peek for this order, or on the
 * page's heading when the list has moved on without the order.
 */
export function focusPeekOpener(orderNo: string): void {
  const openers = document.querySelectorAll<HTMLElement>(`[${PEEK_OPENER}]`);
  for (const opener of openers) {
    if (opener.getAttribute(PEEK_OPENER) === orderNo) {
      opener.focus();
      return;
    }
  }
  focusHeading();
}
