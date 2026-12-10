import { useEffect, useRef, type PointerEvent, type RefObject } from "react";
import { prefersReducedMotion } from "./env";
import { tokenSpring } from "./spring";

/** The most the face tilts toward the press point, in degrees. */
export const MAX_TILT = 3;
/** How small the face gets while it is pressed. */
export const PRESS_SCALE = 0.98;
/** A pointer that travels further than this while down is scrolling, not pressing. */
export const SCROLL_PX = 8;
/** The spring's own time and a little more, then the transform goes away. */
const LINGER_MS = 80;

interface Down {
  id: number;
  x: number;
  y: number;
  pointerType: string;
}

/**
 * The press of a card that is one target. Everything lives in CSS variables
 * and one data attribute on the face (`kit.css` draws them), so a press renders
 * nothing again. While down: `data-press="down"`, the tilt and the scale, and
 * the light at the press point. On release, cancel, leaving or a move far
 * enough to be a scroll: the variables go, `data-press="release"` lets the
 * face spring back, and the attribute goes when the spring is done. The
 * preference for less motion is read here, on each press, because the global
 * clamp in index.css shortens CSS and does not stop a transform set from script.
 */
export function usePressTilt(
  face: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  const down = useRef<Down | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );

  const press = (event: PointerEvent<HTMLElement>) => {
    const node = face.current;
    if (!enabled || !node || !event.isPrimary || event.button !== 0) return;
    if (prefersReducedMotion()) return;
    window.clearTimeout(timer.current);
    // The wrapper's box, not the face's: it does not move while the face does.
    const box = event.currentTarget.getBoundingClientRect();
    const across = (at: number, from: number, size: number) =>
      size > 0
        ? Math.max(-1, Math.min(1, (at - from - size / 2) / (size / 2)))
        : 0;
    const dx = across(event.clientX, box.left, box.width);
    const dy = across(event.clientY, box.top, box.height);
    const set = (name: string, value: string) => {
      node.style.setProperty(name, value);
    };
    // The side that is pressed sinks: right sinks with a positive rotateY,
    // and the bottom sinks with a negative rotateX.
    set("--press-rx", `${(-MAX_TILT * dy).toFixed(2)}deg`);
    set("--press-ry", `${(MAX_TILT * dx).toFixed(2)}deg`);
    set("--press-scale", String(PRESS_SCALE));
    set("--kit-spot-x", `${String(event.clientX - box.left)}px`);
    set("--kit-spot-y", `${String(event.clientY - box.top)}px`);
    set("--kit-spot-on", "1");
    node.dataset.press = "down";
    down.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      pointerType: event.pointerType,
    };
  };

  // Returns false when the event is another pointer's and the press goes on.
  const release = (event?: PointerEvent<HTMLElement>): boolean => {
    const node = face.current;
    const start = down.current;
    // A second finger lifting, or a mouse leaving on a hybrid device, is not
    // the end of the press that is held.
    if (event && start && event.pointerId !== start.id) return false;
    down.current = null;
    if (!node || !start) return true;
    for (const name of ["--press-rx", "--press-ry", "--press-scale"]) {
      node.style.removeProperty(name);
    }
    // A mouse is still over the card and keeps its light; a finger has lifted.
    if (start.pointerType !== "mouse") {
      node.style.setProperty("--kit-spot-on", "0");
    }
    const spring = tokenSpring();
    node.style.setProperty("--press-ease", spring.css);
    node.style.setProperty("--press-ms", `${String(spring.ms)}ms`);
    node.dataset.press = "release";
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      delete node.dataset.press;
    }, spring.ms + LINGER_MS);
    return true;
  };

  const move = (event: PointerEvent<HTMLElement>) => {
    const start = down.current;
    if (event.pointerId !== start?.id) return;
    if (
      Math.hypot(event.clientX - start.x, event.clientY - start.y) > SCROLL_PX
    )
      release();
  };

  return { press, move, release };
}
