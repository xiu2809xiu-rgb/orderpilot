import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * Whether the page is larger than the frame it stands in, so that the frame
 * really scrolls. A pixel more is only how a browser rounds.
 */
export function useScrolls(
  frame: RefObject<HTMLElement | null>,
  sheet: RefObject<HTMLElement | null>,
): boolean {
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const box = frame.current;
    const page = sheet.current;
    if (!box || !page) return;
    const measure = () => {
      setScrolls(
        box.scrollHeight - box.clientHeight > 1 ||
          box.scrollWidth - box.clientWidth > 1,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(page);
    return () => {
      observer.disconnect();
    };
  }, [frame, sheet]);
  return scrolls;
}
