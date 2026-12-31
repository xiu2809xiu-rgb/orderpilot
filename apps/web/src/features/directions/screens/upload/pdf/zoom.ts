/**
 * How large a page can stand. 1 is the width it is given on the screen, and 4
 * makes eight-point print about as large on a phone as the app's own text.
 */
export const ZOOM_LEVELS = [1, 1.5, 2, 3, 4] as const;

export type Zoom = (typeof ZOOM_LEVELS)[number];

/** The page as wide as its place: nothing of it is cut off at the sides. */
export const WHOLE: Zoom = 1;
export const LARGEST: Zoom = 4;

export type ZoomMove = "in" | "out" | "whole";

/** The level after a move, or the same one at either end. */
export function moveZoom(zoom: Zoom, move: ZoomMove): Zoom {
  if (move === "whole") return WHOLE;
  const step = move === "in" ? 1 : -1;
  return ZOOM_LEVELS[ZOOM_LEVELS.indexOf(zoom) + step] ?? zoom;
}

/**
 * What a key asks of the zoom. With Ctrl, Alt or the Command key held it is the
 * browser's own zoom, or nothing of ours.
 */
export function moveOfKey(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">,
): ZoomMove | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  switch (event.key) {
    // Without Shift, the key of the plus sign writes an equals sign.
    case "+":
    case "=":
      return "in";
    case "-":
      return "out";
    case "0":
      return "whole";
    default:
      return null;
  }
}

/** A place on the page, as fractions of its width and its height. */
export interface PagePoint {
  readonly x: number;
  readonly y: number;
}

type Box = Pick<DOMRect, "left" | "top" | "width" | "height">;

/**
 * The place on the page that a person is looking at: the middle of the part of
 * the frame that is on the screen, or of the box they chose when that is in it.
 * Null when the page has no size yet.
 */
export function pointInView(
  { page, frame, chosen }: { page: Box; frame: Box; chosen: Box | null },
  windowHeight: number,
): PagePoint | null {
  if (page.width <= 0 || page.height <= 0) return null;
  const top = Math.max(frame.top, 0);
  const bottom = Math.min(frame.top + frame.height, windowHeight);
  const right = frame.left + frame.width;
  const middle = (box: Box) => ({
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
  });
  const box = chosen && middle(chosen);
  const seen =
    box &&
    box.x >= frame.left &&
    box.x <= right &&
    box.y >= top &&
    box.y <= bottom;
  // A frame that is off the screen whole has no part in view: its own middle stands in.
  const at = seen
    ? box
    : bottom > top
      ? { x: middle(frame).x, y: (top + bottom) / 2 }
      : middle(frame);
  return {
    x: (at.x - page.left) / page.width,
    y: (at.y - page.top) / page.height,
  };
}

/** How far to scroll a frame so that a place on the page stands in its middle. The browser stops at the page's edges. */
export function scrollToMiddle(
  point: PagePoint,
  page: { width: number; height: number },
  frame: { width: number; height: number },
): { left: number; top: number } {
  return {
    left: point.x * page.width - frame.width / 2,
    top: point.y * page.height - frame.height / 2,
  };
}
