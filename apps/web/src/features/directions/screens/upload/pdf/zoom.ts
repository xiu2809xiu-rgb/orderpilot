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

const middleOf = (box: Box): PagePoint => ({
  x: box.left + box.width / 2,
  y: box.top + box.height / 2,
});

/** The part of the frame that is on the screen, or the whole frame when none of it is. */
function partOnScreen(frame: Box, windowHeight: number): Box {
  const top = Math.max(frame.top, 0);
  const bottom = Math.min(frame.top + frame.height, windowHeight);
  if (bottom <= top) return frame;
  return { left: frame.left, width: frame.width, top, height: bottom - top };
}

/**
 * The place on the page that a person is looking at: the middle of what they
 * see of the frame, or of the box they chose when that is in it. Null when the
 * page has no size yet.
 */
export function pointInView(
  { page, frame, chosen }: { page: Box; frame: Box; chosen: Box | null },
  windowHeight: number,
): PagePoint | null {
  if (page.width <= 0 || page.height <= 0) return null;
  const part = partOnScreen(frame, windowHeight);
  const box = chosen && middleOf(chosen);
  const seen =
    box &&
    box.x >= part.left &&
    box.x <= part.left + part.width &&
    box.y >= part.top &&
    box.y <= part.top + part.height;
  const at = seen ? box : middleOf(part);
  return {
    x: (at.x - page.left) / page.width,
    y: (at.y - page.top) / page.height,
  };
}

/**
 * How far to scroll a frame so that a place on the page stands in the middle of
 * what a person sees of the frame. The browser stops at the page's edges.
 */
export function scrollToMiddle(
  point: PagePoint,
  { page, frame }: { page: Pick<Box, "width" | "height">; frame: Box },
  windowHeight: number,
): { left: number; top: number } {
  const middle = middleOf(partOnScreen(frame, windowHeight));
  return {
    left: point.x * page.width - (middle.x - frame.left),
    top: point.y * page.height - (middle.y - frame.top),
  };
}
