import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { appPage, shownPart } from "./appPage";
import { bringTopBack } from "./bringTopBack";
import { pointInView, scrollToMiddle, type PagePoint, type Zoom } from "./zoom";

/** The box of a field or of a line that somebody chose, on the page in the frame. */
const CHOSEN = '[data-selected="true"]';

/** A place nearer than this to the edge of what the screen shows, in px, is not in sight. */
const EDGE = 48;

/** The frame, the page in it, and the box that is chosen on the page. */
interface Places {
  readonly frame: DOMRect;
  readonly page: DOMRect;
  readonly chosen: Element | null;
}

/** A place on the page, and how everything stood when somebody looked at it. */
interface Look {
  readonly point: PagePoint;
  readonly stood: readonly unknown[];
}

const stoodAs = ({ frame, page, chosen }: Places) => [
  chosen,
  frame.top,
  page.left,
  page.top,
  page.width,
];

/** Scrolls the app's page so that a height on the screen comes to the middle of what it shows, when it is not in sight. */
function bringIntoSight(height: number) {
  const { top, bottom } = shownPart();
  const page = appPage();
  if (!page || (height >= top + EDGE && height <= bottom - EDGE)) return;
  page.scrollTop += height - (top + bottom) / 2;
}

/**
 * Keeps what a person looks at in the middle of what they see of the frame,
 * when the page in it gets another size: by a zoom, and by a new width, as when
 * a tablet is turned. What they look at is the chosen box when it is in view,
 * or else what was there. It is taken down while nothing changes, since a new
 * width is only heard of when it is there, and it holds until the person moves
 * the page or chooses something: turned back, a tablet shows the same place.
 * At a zoom it also brings the app's page along: when the top of the frame has
 * gone out of sight, and when the frame does not scroll and the place would be
 * out of sight. Gives a function that takes down what is looked at now.
 */
export function useLookedAt({
  frame,
  sheet,
  zoom,
}: {
  /** What the page scrolls in. */
  frame: RefObject<HTMLElement | null>;
  /** The page itself, which grows. */
  sheet: RefObject<HTMLElement | null>;
  zoom: Zoom;
}): () => void {
  const look = useRef<Look | null>(null);
  /** The width of the frame that the page was put right for. */
  const width = useRef(0);

  const places = useCallback(
    (): Places | null =>
      frame.current && sheet.current
        ? {
            frame: frame.current.getBoundingClientRect(),
            page: sheet.current.getBoundingClientRect(),
            chosen: frame.current.querySelector(CHOSEN),
          }
        : null,
    [frame, sheet],
  );

  const takeDown = useCallback(() => {
    const now = places();
    // With another width than it was put right for, the middle is not what was looked at.
    if (!now || frame.current?.offsetWidth !== width.current) return;
    const stood = stoodAs(now);
    if (look.current?.stood.every((one, at) => one === stood[at])) return;
    const chosen = now.chosen?.getBoundingClientRect() ?? null;
    const point = pointInView({ ...now, chosen }, shownPart());
    if (point) look.current = { point, stood };
  }, [places, frame]);

  /** Puts the place back into the middle of the frame, and gives how far down the screen it is then. */
  const putBack = useCallback(() => {
    const box = frame.current;
    const before = places();
    if (!box || !before || !look.current) return null;
    const { point } = look.current;
    const { left, top } = scrollToMiddle(point, before, shownPart());
    box.scrollLeft = left;
    box.scrollTop = top;
    const now = places() ?? before;
    look.current = { point, stood: stoodAs(now) };
    return now.page.top + point.y * now.page.height;
  }, [places, frame]);

  useLayoutEffect(() => {
    const box = frame.current;
    if (!box) return;
    width.current = box.offsetWidth;
    const observer = new ResizeObserver(() => {
      const now = box.offsetWidth;
      // No width at all is a page that could not be drawn.
      if (now === 0 || now === width.current) return;
      width.current = now;
      putBack();
    });
    observer.observe(box);
    // The frame and the app's page both scroll, and a scroll does not bubble.
    const listening = { capture: true, passive: true };
    document.addEventListener("scroll", takeDown, listening);
    return () => {
      observer.disconnect();
      document.removeEventListener("scroll", takeDown, listening);
    };
  }, [frame, putBack, takeDown]);

  // Before the browser paints, so that the page never jumps to its corner and back.
  useLayoutEffect(() => {
    if (!look.current) return;
    // Zoomed, the frame of a tall page is shorter: for somebody further down the page all of it can be gone.
    bringTopBack(frame.current);
    const height = putBack();
    const box = frame.current;
    if (height === null || !box) return;
    if (box.scrollHeight <= box.clientHeight + 1) bringIntoSight(height);
  }, [zoom, frame, putBack]);

  // Whatever was drawn can have moved the page, or chosen a box on it.
  useLayoutEffect(takeDown);

  return takeDown;
}
