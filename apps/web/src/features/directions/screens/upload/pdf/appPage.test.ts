import { afterEach, describe, expect, it } from "vitest";
import { bringIntoSight, isInSight, shownPart } from "./appPage";

/** The app's page on the screen, from one height to another. */
function appPageAt(top: number, bottom: number) {
  const main = document.createElement("main");
  main.id = "main";
  main.getBoundingClientRect = () => new DOMRect(0, top, 900, bottom - top);
  document.body.append(main);
  return main;
}

afterEach(() => {
  document.getElementById("main")?.remove();
});

const frameAt = (top: number, bottom: number) =>
  new DOMRect(0, top, 400, bottom - top);

describe("what the screen shows of the app's page", () => {
  it("is what its bar and the strip of open records leave, and the window where there is no app around it", () => {
    expect(shownPart()).toEqual({ top: 0, bottom: window.innerHeight });
    appPageAt(118, 700);
    expect(shownPart()).toEqual({ top: 118, bottom: 700 });
  });
});

describe("whether a place is in sight", () => {
  it("is so 48 px from the screen's edge and further in, for a frame that the screen shows a part of", () => {
    appPageAt(100, 800);
    const frame = frameAt(50, 1250);
    const inSight = (height: number) => isInSight(height, frame);
    expect([147, 148, 752, 753].map(inSight)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it("is so up to the very edge of a frame that stands there whole, and of no other", () => {
    appPageAt(100, 800);
    const near = (frame: DOMRect) =>
      [101, 799].map((height) => isInSight(height, frame));
    expect(near(frameAt(100, 800))).toEqual([true, true]);
    expect(near(frameAt(99, 800))).toEqual([false, false]);
    expect(near(frameAt(100, 801))).toEqual([false, false]);
  });
});

describe("bringing a place into sight", () => {
  it("puts it in the middle of the screen when it is not in sight, and moves nothing when it is", () => {
    const main = appPageAt(100, 800);
    main.scrollTop = 30;
    bringIntoSight(500, frameAt(150, 1350));
    expect(main.scrollTop).toBe(30);
    bringIntoSight(1000, frameAt(150, 1350));
    expect(main.scrollTop).toBe(30 + 1000 - 450);
  });

  it("does nothing where there is no app around it", () => {
    expect(() => {
      bringIntoSight(5000, frameAt(0, 6000));
    }).not.toThrow();
  });
});
