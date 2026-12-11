import { useEffect, useState, type RefObject } from "react";

/** A width must have been still this long before the page is drawn again. */
export const WIDTH_SETTLE_MS = 150;
/** And it must have moved this far from the width that was drawn. */
export const WIDTH_STEP_PX = 8;

/**
 * The width of an element in CSS pixels, for deciding when to draw again. The
 * first width is taken at once, so the first drawing waits for nothing. After
 * that a width counts only once it has stopped changing for 150 ms and is 8 px
 * or more from the one last drawn: dragging a window edge or turning a tablet
 * draws once, not on every frame. Null until the element has a width.
 */
export function useStableWidth(
  target: RefObject<HTMLElement | null>,
): number | null {
  const [width, setWidth] = useState<number | null>(null);

  useEffect(() => {
    const node = target.current;
    if (!node) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let drawn: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const next = entries.at(-1)?.contentRect.width ?? 0;
      if (next <= 0) return;
      if (drawn === null) {
        drawn = next;
        setWidth(next);
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (drawn !== null && Math.abs(next - drawn) >= WIDTH_STEP_PX) {
          drawn = next;
          setWidth(next);
        }
      }, WIDTH_SETTLE_MS);
    });
    observer.observe(node);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [target]);

  return width;
}
