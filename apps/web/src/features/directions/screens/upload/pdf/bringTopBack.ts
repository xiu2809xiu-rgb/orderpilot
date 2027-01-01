/**
 * Brings the top of the page's frame back when it has gone out over the
 * window's edge. Where the top is in sight nothing moves: the buttons over it
 * are then under somebody's pointer.
 */
export function bringTopBack(frame: HTMLElement | null) {
  if (frame && frame.getBoundingClientRect().top < 0) {
    frame.scrollIntoView({ block: "start" });
  }
}
