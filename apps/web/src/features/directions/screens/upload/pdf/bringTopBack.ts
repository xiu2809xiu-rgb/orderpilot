import { shownPart } from "./appPage";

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
