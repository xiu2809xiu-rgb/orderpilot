import type { Stretch } from "./zoom";

/** The part of the app that scrolls, under its bar. */
export const appPage = () => document.getElementById("main");

/**
 * What of the screen shows the app's page. The bar and the strip of open
 * records stand over it, and a notice can stand under it, so it is less than
 * the window. Without the app around it, it is the window.
 */
export function shownPart(): Stretch {
  const page = appPage()?.getBoundingClientRect();
  return page
    ? { top: page.top, bottom: page.bottom }
    : { top: 0, bottom: window.innerHeight };
}

/** Whether the screen shows any of the frame. */
export function isOnScreen(frame: Pick<DOMRect, "top" | "bottom">) {
  const { top, bottom } = shownPart();
  return frame.bottom > top && frame.top < bottom;
}

/** In a frame that the screen shows a part of, a place nearer than this to the screen's edge, in px, is not in sight. */
const EDGE = 48;

/** Whether a height on the screen is in sight. In a frame that stands there whole it always is, and moving the app's page would only move what is beside it. */
export function isInSight(height: number, frame: DOMRect) {
  const { top, bottom } = shownPart();
  if (frame.top >= top && frame.bottom <= bottom) return true;
  return height >= top + EDGE && height <= bottom - EDGE;
}

/** Scrolls the app's page so that a height on the screen comes to the middle of what it shows, when it is not in sight. */
export function bringIntoSight(height: number, frame: DOMRect) {
  const page = appPage();
  if (!page || isInSight(height, frame)) return;
  const { top, bottom } = shownPart();
  page.scrollTop += height - (top + bottom) / 2;
}
