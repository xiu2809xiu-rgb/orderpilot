import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { bringTopBack } from "./bringTopBack";
import {
  moveOfKey,
  moveZoom,
  pointInView,
  scrollToMiddle,
  WHOLE,
  type PagePoint,
  type Zoom,
  type ZoomMove,
} from "./zoom";

/** The box of a field or of a line that somebody chose, on the page in the frame. */
const CHOSEN = '[data-selected="true"]';

/**
 * How large the page stands in its frame, and the ways to change it: `move` for
 * the buttons, and the keys + - and 0 while the focus is in the viewer, and
 * nowhere else on the page (WCAG 2.1.4). What a person was looking at stays in
 * the middle of what they see of the frame: the chosen box when it is in view,
 * or else what was there.
 */
export function useZoom({
  viewer,
  frame,
  sheet,
  off,
}: {
  /** The whole viewer: the keys work while the focus is in it. */
  viewer: RefObject<HTMLElement | null>;
  /** What the page scrolls in. */
  frame: RefObject<HTMLElement | null>;
  /** The page itself, which grows. */
  sheet: RefObject<HTMLElement | null>;
  /** True while there is no page to zoom. */
  off: boolean;
}) {
  const [zoom, setZoom] = useState<Zoom>(WHOLE);
  const lookedAt = useRef<PagePoint | null>(null);

  const move = useCallback(
    (by: ZoomMove) => {
      const chosen = frame.current?.querySelector(CHOSEN);
      lookedAt.current =
        frame.current && sheet.current
          ? pointInView(
              {
                page: sheet.current.getBoundingClientRect(),
                frame: frame.current.getBoundingClientRect(),
                chosen: chosen?.getBoundingClientRect() ?? null,
              },
              window.innerHeight,
            )
          : null;
      setZoom((now) => moveZoom(now, by));
    },
    [frame, sheet],
  );

  // Before the browser paints, so that the page never jumps to its corner and back.
  useLayoutEffect(() => {
    const point = lookedAt.current;
    if (!point || !frame.current || !sheet.current) return;
    // Zoomed, the frame of a tall page is shorter: for somebody further down the page all of it can be gone.
    bringTopBack(frame.current);
    const { left, top } = scrollToMiddle(
      point,
      {
        page: sheet.current.getBoundingClientRect(),
        frame: frame.current.getBoundingClientRect(),
      },
      window.innerHeight,
    );
    frame.current.scrollLeft = left;
    frame.current.scrollTop = top;
  }, [zoom, frame, sheet]);

  useEffect(() => {
    const node = viewer.current;
    if (!node || off) return;
    const onKey = (event: KeyboardEvent) => {
      const by = moveOfKey(event);
      if (!by) return;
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
