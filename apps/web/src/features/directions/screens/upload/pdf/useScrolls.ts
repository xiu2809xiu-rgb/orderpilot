import { useEffect, useState, type RefObject } from "react";

/** Whether a frame holds more than it shows, down. A pixel more is only how a browser rounds. */
export const scrollsDown = (
  box: Pick<Element, "scrollHeight" | "clientHeight">,
) => box.scrollHeight - box.clientHeight > 1;

/**
 * Whether the page at 100 % is taller than the frame it stands in, so that the
 * frame really scrolls. It is never wider than its frame there.
 */
export function useScrolls(
  frame: RefObject<HTMLElement | null>,
  sheet: RefObject<HTMLElement | null>,
): boolean {
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const box = frame.current;
    const page = sheet.current;
    if (!box || !page) return;
    // It tells the sizes that it finds, too, and not only new ones.
    const observer = new ResizeObserver(() => {
      setScrolls(scrollsDown(box));
    });
    observer.observe(box);
    observer.observe(page);
    return () => {
      observer.disconnect();
    };
  }, [frame, sheet]);
  return scrolls;
}
