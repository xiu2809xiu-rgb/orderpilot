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
  return page && page.height > 0
    ? { top: page.top, bottom: page.bottom }
    : { top: 0, bottom: window.innerHeight };
}
