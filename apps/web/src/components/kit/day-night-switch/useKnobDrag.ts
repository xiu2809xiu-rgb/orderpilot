import {
  useCallback,
  useEffect,
  useRef,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { KnobDrag } from "./knobDrag";

type KnobEvent = PointerEvent<HTMLButtonElement>;

/** Where the knob is: 1 by day, 0 by night. dayNightSwitch.css draws from it. */
const PLACE = "--dn-day";
/**
 * After a drag the knob waits this long for the new `checked`. The theme
 * changes inside a view transition, which is a few frames after the release,
 * and without the wait the knob would start back in between.
 */
export const WAIT_MS = 500;
/** A browser's own click comes this soon after the release it belongs to. */
const CLICK_WITHIN_MS = 100;

/** Where the knob stands on the screen, also half way through its glide. */
function placeOf(knob: HTMLElement, checked: boolean): number {
  const shown = Number.parseFloat(
    getComputedStyle(knob).getPropertyValue(PLACE),
  );
  return Number.isNaN(shown) ? Number(checked) : shown;
}

/** The switch goes on hearing a pointer that has left it. */
function follow({ currentTarget, pointerId }: KnobEvent): void {
  try {
    currentTarget.setPointerCapture(pointerId);
  } catch {
    // A press that a script made has no pointer to follow, and needs none.
  }
}

function isOver({ currentTarget, clientX, clientY }: KnobEvent): boolean {
  const box = currentTarget.getBoundingClientRect();
  return (
    clientX >= box.left &&
    clientX <= box.right &&
    clientY >= box.top &&
    clientY <= box.bottom
  );
}

/**
 * Lets a person drag the switch's knob. `onDrop` hears of a drag that ends on
 * the other side, once. A drag that ends where it began reports nothing.
 */
export function useKnobDrag(
  checked: boolean,
  onDrop: (day: boolean, event: KnobEvent) => void,
) {
  const knob = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ pointerId: number; knob: KnobDrag } | null>(null);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The release whose click is no press of its own. */
  const released = useRef(Number.NEGATIVE_INFINITY);

  /** `checked` alone says again where the knob is, and it glides there. */
  const letGo = useCallback(() => {
    drag.current = null;
    clearTimeout(waiting.current);
    knob.current?.removeAttribute("data-held");
    knob.current?.style.removeProperty(PLACE);
  }, []);

  // A change from outside ends a drag, and so does leaving the page.
  useEffect(() => letGo, [checked, letGo]);

  return {
    knob,

    /** Whether this click is only the end of a drag, or of a press that slid off. */
    isEndOfDrag: (event: MouseEvent) =>
      // A key press and a screen reader's click have no detail, and always count.
      event.detail > 0 && event.timeStamp - released.current < CLICK_WITHIN_MS,

    handlers: {
      onPointerDown: (event: KnobEvent) => {
        if (!event.isPrimary || event.button !== 0) return;
        clearTimeout(waiting.current);
        // The click of the last release has come by now, or never will.
        released.current = Number.NEGATIVE_INFINITY;
        drag.current = {
          pointerId: event.pointerId,
          knob: new KnobDrag({
            x: event.clientX,
            at: event.timeStamp,
            day: placeOf(event.currentTarget, checked),
            width: event.currentTarget.getBoundingClientRect().width,
          }),
        };
        follow(event);
      },

      onPointerMove: (event: KnobEvent) => {
        if (drag.current?.pointerId !== event.pointerId) return;
        const day = drag.current.knob.moveTo(event.clientX, event.timeStamp);
        if (day === null) return;
        event.currentTarget.setAttribute("data-held", "");
        event.currentTarget.style.setProperty(PLACE, String(day));
      },

      onPointerUp: (event: KnobEvent) => {
        if (drag.current?.pointerId !== event.pointerId) return;
        // The last step of the way may come with the release alone.
        drag.current.knob.moveTo(event.clientX, event.timeStamp);
        const day = drag.current.knob.release();
        if (day !== null || !isOver(event)) released.current = event.timeStamp;
        letGo();
        if (day === null || day === checked) return;
        event.currentTarget.style.setProperty(PLACE, String(Number(day)));
        waiting.current = setTimeout(letGo, WAIT_MS);
        onDrop(day, event);
      },

      onPointerCancel: letGo,

      // It comes after every release too, and then the drag is over already.
      onLostPointerCapture: () => {
        if (drag.current) letGo();
      },
    },
  };
}
