import { describe, expect, it } from "vitest";
import {
  LARGEST,
  moveOfKey,
  moveZoom,
  pointInView,
  scrollToMiddle,
  WHOLE,
  ZOOM_LEVELS,
} from "./zoom";

/** A screen that shows nothing but the page, 900 px of it. */
const WINDOW = { top: 0, bottom: 900 };

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
});

describe("the levels of the zoom", () => {
  it("goes up one level at a time to 400 %, and stops there", () => {
    const seen: number[] = [WHOLE];
    let zoom = WHOLE;
    for (let press = 0; press < 6; press += 1) {
      zoom = moveZoom(zoom, "in");
      seen.push(zoom);
    }
    expect(seen).toEqual([1, 1.5, 2, 3, 4, 4, 4]);
    expect(zoom).toBe(LARGEST);
  });

  it("goes down one level at a time to the whole width, and stops there", () => {
    expect(moveZoom(4, "out")).toBe(3);
    expect(moveZoom(1.5, "out")).toBe(1);
    expect(moveZoom(1, "out")).toBe(1);
  });

  it("goes back to the whole width from any level at once", () => {
    for (const zoom of ZOOM_LEVELS) expect(moveZoom(zoom, "whole")).toBe(WHOLE);
  });
});

describe("the keys of the zoom", () => {
  const key = (name: string, held: Partial<Record<string, boolean>> = {}) =>
    moveOfKey({
      key: name,
      ctrlKey: held.ctrl ?? false,
      metaKey: held.meta ?? false,
      altKey: held.alt ?? false,
    });

  it("reads plus, minus and nought, and the plus key without Shift", () => {
    expect(key("+")).toBe("in");
    expect(key("=")).toBe("in");
    expect(key("-")).toBe("out");
    expect(key("0")).toBe("whole");
  });

  it("leaves the browser's own zoom, and every other key, alone", () => {
    expect(key("+", { ctrl: true })).toBeNull();
    expect(key("-", { meta: true })).toBeNull();
    expect(key("0", { ctrl: true })).toBeNull();
    expect(key("0", { alt: true })).toBeNull();
    expect(key("1")).toBeNull();
    expect(key("ArrowDown")).toBeNull();
  });
});

describe("the place on the page a person looks at", () => {
  it("is the middle of a frame that is on the screen whole", () => {
    const frame = box(100, 50, 400, 600);
    expect(pointInView({ page: frame, frame, chosen: null }, WINDOW)).toEqual({
      x: 0.5,
      y: 0.5,
    });
  });

  it("is the middle of the part that is on the screen, when the frame is taller", () => {
    // From 100 to 900 of the window, so 500, which is 400 down a page 1,000 tall.
    const frame = box(0, 100, 700, 1000);
    expect(pointInView({ page: frame, frame, chosen: null }, WINDOW)?.y).toBe(
      0.4,
    );
    // The page scrolled up by 600: its part from 600 to 1,000 is left.
    const scrolled = box(0, -600, 700, 1000);
    expect(
      pointInView({ page: scrolled, frame: scrolled, chosen: null }, WINDOW)?.y,
    ).toBe(0.8);
  });

  it("counts from the page, which a zoomed frame has scrolled", () => {
    const frame = box(100, 100, 400, 600);
    // Twice the frame's width, scrolled 200 to the right and 300 down.
    const page = box(-100, -200, 800, 1200);
    expect(pointInView({ page, frame, chosen: null }, WINDOW)).toEqual({
      x: 0.5,
      y: 0.5,
    });
    const atTheTopLeft = box(100, 100, 800, 1200);
    expect(
      pointInView({ page: atTheTopLeft, frame, chosen: null }, WINDOW),
    ).toEqual({ x: 0.25, y: 0.25 });
  });

  it("is the chosen box, when that is in view", () => {
    const frame = box(0, 0, 400, 600);
    const chosen = box(300, 60, 40, 20);
    expect(pointInView({ page: frame, frame, chosen }, WINDOW)).toEqual({
      x: 0.8,
      y: 70 / 600,
    });
  });

  it("is not a chosen box that was scrolled out of the frame, or out of the window", () => {
    const frame = box(0, 0, 400, 600);
    const page = box(0, 0, 800, 1200);
    const middle = { x: 0.25, y: 0.25 };
    const places = {
      below: box(100, 700, 40, 20),
      above: box(100, -50, 40, 20),
      right: box(500, 100, 40, 20),
      left: box(-90, 100, 40, 20),
    };
    for (const chosen of Object.values(places)) {
      expect(pointInView({ page, frame, chosen }, WINDOW)).toEqual(middle);
    }
    // In the frame, and under the window's edge, or behind what stands over the page.
    const at = (chosen: ReturnType<typeof box>, top: number, bottom: number) =>
      pointInView({ page: frame, frame, chosen }, { top, bottom })?.y;
    expect(at(box(0, 500, 40, 20), 0, 400)).toBe(200 / 600);
    expect(at(box(0, 80, 40, 20), 120, 900)).toBe(360 / 600);
  });

  it("is a chosen box on the very edge of what is seen", () => {
    const frame = box(0, 0, 400, 600);
    const page = box(0, 0, 800, 1200);
    const at = (chosen: ReturnType<typeof box>) =>
      pointInView({ page, frame, chosen }, WINDOW);
    expect(at(box(-20, 110, 40, 20))).toEqual({ x: 0, y: 0.1 });
    expect(at(box(380, 110, 40, 20))).toEqual({ x: 0.5, y: 0.1 });
    expect(at(box(60, -10, 40, 20))).toEqual({ x: 0.1, y: 0 });
    expect(at(box(60, 590, 40, 20))).toEqual({ x: 0.1, y: 0.5 });
  });

  it("is the frame's own middle when none of the frame is on the screen", () => {
    // The second one starts where the window ends.
    for (const top of [1200, 900]) {
      const frame = box(0, top, 400, 600);
      expect(pointInView({ page: frame, frame, chosen: null }, WINDOW)).toEqual(
        {
          x: 0.5,
          y: 0.5,
        },
      );
    }
  });

  it("is nothing while the page has no size", () => {
    for (const [width, height] of [
      [0, 0],
      [400, 0],
      [0, 600],
    ] as const) {
      const none = box(0, 0, width, height);
      expect(
        pointInView({ page: none, frame: none, chosen: null }, WINDOW),
      ).toBeNull();
    }
  });
});

describe("scrolling a place to the middle of the frame", () => {
  it("puts it half a frame from the left and from the top, wherever the frame stands", () => {
    expect(
      scrollToMiddle(
        { x: 0.5, y: 0.25 },
        {
          page: { width: 1600, height: 2400 },
          frame: box(100, 50, 400, 600),
        },
        WINDOW,
      ),
    ).toEqual({ left: 600, top: 300 });
  });

  it("asks for less than nothing near an edge, where the browser stops at the edge", () => {
    expect(
      scrollToMiddle(
        { x: 0, y: 0 },
        { page: { width: 800, height: 1200 }, frame: box(0, 0, 400, 600) },
        WINDOW,
      ),
    ).toEqual({ left: -200, top: -300 });
  });

  it("means the middle of what is on the screen of the frame", () => {
    const point = { x: 0.5, y: 0.5 };
    const page = { width: 800, height: 1200 };
    // Only its first 200 are over the window's foot: 100 is their middle.
    expect(
      scrollToMiddle(point, { page, frame: box(0, 700, 400, 600) }, WINDOW).top,
    ).toBe(600 - 100);
    // Only its last 200 are under the window's head: 500 is their middle.
    expect(
      scrollToMiddle(point, { page, frame: box(0, -400, 400, 600) }, WINDOW)
        .top,
    ).toBe(600 - 500);
    // The app's bar and its strip hide the first 120: 360 is the middle of the rest.
    expect(
      scrollToMiddle(
        point,
        { page, frame: box(0, 0, 400, 600) },
        { top: 120, bottom: 900 },
      ).top,
    ).toBe(600 - 360);
    // None of it is on the screen.
    expect(
      scrollToMiddle(point, { page, frame: box(0, 1000, 400, 600) }, WINDOW)
        .top,
    ).toBe(600 - 300);
  });
});
