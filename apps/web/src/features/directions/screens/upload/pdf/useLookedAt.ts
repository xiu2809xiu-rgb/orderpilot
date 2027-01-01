import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { isTyping } from "@/app/shell/shortcuts";
import { appPage, shownPart } from "./appPage";
import { bringTopBack } from "./bringTopBack";
import {
  isInView,
  pointInView,
  scrollToMiddle,
  type PagePoint,
  type Zoom,
} from "./zoom";

/** The box of a field or of a line that somebody chose, on the page in the frame. */
const CHOSEN = '[data-selected="true"]';

/** A place nearer than this to the edge of what the screen shows, in px, is not in sight. */
const EDGE = 48;

/** The frame, the page in it, and the box that is chosen on the page. */
interface Places {
  readonly box: HTMLElement;
  readonly frame: DOMRect;
  readonly page: DOMRect;
  readonly chosenBox: Element | null;
  readonly chosen: DOMRect | null;
}

/** A place on the page, and how everything stood when somebody looked at it. */
interface Look {
  readonly point: PagePoint;
  /** Somebody moved the page there, or chose it. A page at its top with nothing chosen stays at its top. */
  readonly meant: boolean;
  readonly inSight: boolean;
  readonly stood: readonly unknown[];
}

const stoodAs = ({ frame, page, chosenBox }: Places) => [
  chosenBox,
  frame.top,
  page.left,
  page.top,
  page.width,
];

/** The sizes that decide where the middle of the frame is: its own, and how much the screen shows. */
const sizesOf = (box: HTMLElement) =>
  [box.offsetWidth, box.offsetHeight, appPage()?.clientHeight].join(" ");

const heightOf = (point: PagePoint, page: DOMRect) =>
  page.top + point.y * page.height;

function isInSight(height: number) {
  const { top, bottom } = shownPart();
  return height >= top + EDGE && height <= bottom - EDGE;
}

/** Scrolls the app's page so that a height on the screen comes to the middle of what it shows, when it is not in sight. */
function bringIntoSight(height: number) {
  const { top, bottom } = shownPart();
  const page = appPage();
  if (page && !isInSight(height)) page.scrollTop += height - (top + bottom) / 2;
}

const lookAt = (point: PagePoint, now: Places): Look => ({
  point,
  meant:
    now.box.scrollTop > 0 ||
    now.box.scrollLeft > 0 ||
    (now.chosen !== null && isInView(now.chosen, now.frame, shownPart())),
  inSight: isInSight(heightOf(point, now.page)),
  stood: stoodAs(now),
});

/**
 * Keeps what a person looks at in the middle of what they see of the frame,
 * when the page or the frame gets another size: by a zoom, and when a tablet is
 * turned or a window made narrower. What they look at is the chosen box when it
 * is in view, or else what was there. It is taken down while nothing changes,
 * since a new size is only heard of when it is there, and it holds until the
 * person moves the page or chooses something: turned back, a tablet shows the
 * same place. The app's page comes along when the place would be out of sight:
 * at a zoom where the frame does not scroll, and at a new size when it was in
 * sight before. Gives a function that takes down what is looked at now.
 */
export function useLookedAt({
  frame,
  sheet,
  pageNo,
  zoom,
}: {
  /** What the page scrolls in. */
  frame: RefObject<HTMLElement | null>;
  /** The page itself, which grows. */
  sheet: RefObject<HTMLElement | null>;
  pageNo: number;
  zoom: Zoom;
}): () => void {
  const look = useRef<Look | null>(null);
  /** The sizes that the page was put right for. */
  const settled = useRef("");

  const places = useCallback((): Places | null => {
    const box = frame.current;
    if (!box || !sheet.current) return null;
    const chosenBox = box.querySelector(CHOSEN);
    return {
      box,
      frame: box.getBoundingClientRect(),
      page: sheet.current.getBoundingClientRect(),
      chosenBox,
      chosen: chosenBox?.getBoundingClientRect() ?? null,
    };
  }, [frame, sheet]);

  const takeDown = useCallback(() => {
    const now = places();
    // With other sizes than it was put right for, the middle is not what was looked at.
    if (!now || sizesOf(now.box) !== settled.current) return;
    const stood = stoodAs(now);
    if (look.current?.stood.every((one, at) => one === stood[at])) return;
    const point = pointInView(now, shownPart());
    if (point) look.current = lookAt(point, now);
  }, [places]);

  /** Puts a place back into the middle of the frame, and with `follow` the app's page brings it into sight. */
  const putBack = useCallback(
    (point: PagePoint, follow: boolean) => {
      const before = places();
      if (!before) return null;
      const { left, top } = scrollToMiddle(point, before, shownPart());
      before.box.scrollLeft = left;
      before.box.scrollTop = top;
      const now = places() ?? before;
      if (!follow) return now;
      bringIntoSight(heightOf(point, now.page));
      return places() ?? now;
    },
    [places],
  );

  // Another page starts at its top, whatever was looked at on the one before. How far to the side a person looks stays.
  useLayoutEffect(() => {
    const box = frame.current;
    if (!box) return;
    box.scrollTop = 0;
    look.current = null;
    settled.current = sizesOf(box);
  }, [pageNo, frame]);

  useLayoutEffect(() => {
    const box = frame.current;
    if (!box) return;
    const observer = new ResizeObserver(() => {
      const sizes = sizesOf(box);
      // No width at all is a page that could not be drawn.
      if (box.offsetWidth === 0 || sizes === settled.current) return;
      settled.current = sizes;
      const was = look.current;
      if (!was?.meant) {
        look.current = null;
        takeDown();
        return;
      }
      // Somebody who types looks at their line, which the browser keeps in sight over its own keyboard.
      const follow = was.inSight && !isTyping(document.activeElement);
      const now = putBack(was.point, follow);
      if (now) look.current = { ...was, stood: stoodAs(now) };
    });
    observer.observe(box);
    const page = appPage();
    if (page) observer.observe(page);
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
    const box = frame.current;
    const was = look.current;
    if (!box || !was) return;
    // Zoomed, the frame of a tall page is shorter: for somebody further down the page all of it can be gone.
    bringTopBack(box);
    const now = putBack(was.point, box.scrollHeight <= box.clientHeight + 1);
    settled.current = sizesOf(box);
    if (now) look.current = lookAt(was.point, now);
  }, [zoom, frame, putBack]);

  // Whatever was drawn can have moved the page, or chosen a box on it.
  useLayoutEffect(takeDown);

  return takeDown;
}
