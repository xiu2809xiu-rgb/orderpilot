import { createEvent, fireEvent } from "@testing-library/react";
import { ONE_PRESS_MS } from "@/components/common/useHold";

let last = 0;

/**
 * One press of a `HoldButton`, as a screen reader may make it: a click, with nothing
 * before it. It says of itself that it came half a second after all there was, so
 * that it counts as a press of its own and no test has to wait.
 */
export function pressOnce(button: HTMLElement): void {
  const click = createEvent.click(button);
  last = Math.max(last, click.timeStamp) + ONE_PRESS_MS;
  Object.defineProperty(click, "timeStamp", { value: last });
  fireEvent(button, click);
}

/** Confirms with a `HoldButton`, by the two presses that need no holding. */
export function pressTwice(button: HTMLElement): void {
  pressOnce(button);
  pressOnce(button);
}
