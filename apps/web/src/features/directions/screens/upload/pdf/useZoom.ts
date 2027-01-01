import { useCallback, useEffect, useState, type RefObject } from "react";
import { isTyping } from "@/app/shell/shortcuts";
import { useLookedAt } from "./useLookedAt";
import { moveOfKey, moveZoom, WHOLE, type Zoom, type ZoomMove } from "./zoom";

/**
 * How large the page stands in its frame, and the ways to change it: `move` for
 * the buttons, and the keys + - and 0 while the focus is in the viewer, but not
 * in a text that somebody types there, and nowhere else on the page (WCAG
 * 2.1.4). What a person was looking at stays in the middle of what they see,
 * and another page has the same size and starts at its top.
 */
export function useZoom({
  viewer,
  frame,
  sheet,
  pageNo,
  off,
}: {
  /** The whole viewer: the keys work while the focus is in it. */
  viewer: RefObject<HTMLElement | null>;
  /** What the page scrolls in. */
  frame: RefObject<HTMLElement | null>;
  /** The page itself, which grows. */
  sheet: RefObject<HTMLElement | null>;
  pageNo: number;
  /** True while there is no page to zoom. */
  off: boolean;
}) {
  const [zoom, setZoom] = useState<Zoom>(WHOLE);
  const takeDown = useLookedAt({ frame, sheet, pageNo, zoom });

  const move = useCallback(
    (by: ZoomMove) => {
      takeDown();
      setZoom((now) => moveZoom(now, by));
    },
    [takeDown],
  );

  useEffect(() => {
    const node = viewer.current;
    if (!node || off) return;
    const onKey = (event: KeyboardEvent) => {
      const by = moveOfKey(event);
      if (!by || isTyping(event.target)) return;
      event.preventDefault();
      move(by);
    };
    node.addEventListener("keydown", onKey);
    return () => {
      node.removeEventListener("keydown", onKey);
    };
  }, [viewer, move, off]);

  return { zoom, move };
}
