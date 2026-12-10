import { describe, expect, it } from "vitest";
import {
  canvasScale,
  clampedRatio,
  MAX_CANVAS_PIXELS,
  MAX_CANVAS_SIDE,
} from "./canvasScale";

const A4 = { widthPt: 595.28, heightPt: 841.89 };

describe("the ratio of a screen", () => {
  it("is kept between 1 and 2", () => {
    expect(clampedRatio(0.5)).toBe(1);
    expect(clampedRatio(1)).toBe(1);
    expect(clampedRatio(1.5)).toBe(1.5);
    expect(clampedRatio(3)).toBe(2);
  });

  it("is 1 for a value that is not a number", () => {
    expect(clampedRatio(Number.NaN)).toBe(1);
    expect(clampedRatio(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe("the scale a page is drawn at", () => {
  it("makes the canvas as wide as the box on screen times the clamped ratio", () => {
    expect(canvasScale(480, A4, 1) * A4.widthPt).toBeCloseTo(480, 6);
    expect(canvasScale(480, A4, 2) * A4.widthPt).toBeCloseTo(960, 6);
    expect(canvasScale(480, A4, 3) * A4.widthPt).toBeCloseTo(960, 6);
    expect(canvasScale(480, A4, 0.5) * A4.widthPt).toBeCloseTo(480, 6);
  });

  it("is lowered so that a canvas never holds more pixels than a browser allows", () => {
    const page = { widthPt: 1000, heightPt: 1000 };
    const scale = canvasScale(4000, page, 2);
    expect(scale).toBeLessThan((4000 * 2) / page.widthPt);
    expect(page.widthPt * scale * page.heightPt * scale).toBeLessThanOrEqual(
      MAX_CANVAS_PIXELS + 1,
    );
  });

  it("is lowered so that no side is longer than a canvas may be", () => {
    const page = { widthPt: 100, heightPt: 20_000 };
    const scale = canvasScale(480, page, 2);
    expect(page.heightPt * scale).toBeLessThanOrEqual(MAX_CANVAS_SIDE + 1e-6);
  });
});
