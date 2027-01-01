import { isOnScreen, shownPart } from "./appPage";

/**
 * Brings the top of the page's frame back when it has gone out of sight under
 * the app's bar. Where the top is in sight nothing moves: the buttons over it
 * are then under somebody's pointer.
 */
export function bringTopBack(frame: HTMLElement | null) {
  if (frame && frame.getBoundingClientRect().top < shownPart().top) {
    frame.scrollIntoView({ block: "start" });
  }
}

/**
 * Has the page that somebody turned to on the screen. Beside the small pages,
 * which stay there, the top of a tall page can be far above. With the small
 * pages under it nothing moves under the finger, unless none of the page is on
 * the screen: that is so after one as long as a till roll, which was far taller.
 */
export function showTurned(frame: HTMLElement | null, beside: boolean) {
  if (!frame) return;
  if (beside || !isOnScreen(frame.getBoundingClientRect())) {
    bringTopBack(frame);
  }
}
