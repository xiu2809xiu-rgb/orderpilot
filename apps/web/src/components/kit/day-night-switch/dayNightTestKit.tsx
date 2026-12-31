import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { vi } from "vitest";
import { DayNightSwitch } from "./DayNightSwitch";

const NAME = "Light theme";
/** Where the switch stands on the test's page. */
export const LEFT = 100;
const WIDTH = 69;
const HEIGHT = 36;
/** The middle of the knob, by day on the right and by night on the left. */
export const DAY_X = LEFT + 51;
export const NIGHT_X = LEFT + 18;

interface Pointer {
  readonly y?: number;
  readonly button?: number;
  readonly pointerId?: number;
  readonly isPrimary?: boolean;
}

type PointerKind =
  | "pointerdown"
  | "pointermove"
  | "pointerup"
  | "pointercancel"
  | "lostpointercapture";

/** A switch of a size, whose page keeps what it reports, as the theme does. */
export function renderSwitch({ checked = true, sound = true } = {}) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(LEFT, 0, WIDTH, HEIGHT),
  );
  const onChange = vi.fn();
  function Page() {
    const [day, setDay] = useState(checked);
    return (
      <DayNightSwitch
        checked={day}
        label={NAME}
        sound={sound}
        onCheckedChange={(next) => {
          onChange(next);
          setDay(next);
        }}
      />
    );
  }
  render(<Page />);
  return { knob: screen.getByRole("switch"), onChange };
}

/** One event of a pointer, at a moment that the test chooses. */
export function point(
  knob: HTMLElement,
  kind: PointerKind,
  x: number,
  at: number,
  { y = HEIGHT / 2, button = 0, pointerId = 1, isPrimary = true }: Pointer = {},
) {
  const event = new MouseEvent(kind, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    button,
  });
  Object.defineProperties(event, {
    timeStamp: { value: at },
    pointerId: { value: pointerId },
    isPrimary: { value: isPrimary },
  });
  fireEvent(knob, event);
}

/** The click that a browser sends right after a release. A key sends one with no detail. */
export function clickAt(knob: HTMLElement, at: number, detail = 1) {
  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    detail,
  });
  Object.defineProperty(event, "timeStamp", { value: at });
  fireEvent(knob, event);
}

/** A drag by a pointer that takes its time, with the browser's click at its end. */
export function drag(knob: HTMLElement, ...places: [number, ...number[]]) {
  let at = 1000;
  point(knob, "pointerdown", places[0], at);
  for (const x of places.slice(1)) {
    at += 100;
    point(knob, "pointermove", x, at);
  }
  at += 100;
  const end = places.at(-1) ?? places[0];
  point(knob, "pointerup", end, at);
  point(knob, "lostpointercapture", end, at);
  clickAt(knob, at);
}

/** Where a drag holds the knob, or an empty text while `checked` alone says it. */
export function heldAt(knob: HTMLElement): string {
  return knob.style.getPropertyValue("--dn-day");
}
