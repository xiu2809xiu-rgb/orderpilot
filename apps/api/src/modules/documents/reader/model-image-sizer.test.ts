import { describe, expect, it } from "vitest";
import {
  HIGH_RESOLUTION_TIER,
  ModelImageSizer,
  STANDARD_TIER,
  tierOf,
  visualTokensOf,
} from "./model-image-sizer.mjs";

describe("the size a vision model sees an image at", () => {
  const standard = new ModelImageSizer(STANDARD_TIER);

  it("gives the examples of the Claude API's own guide", () => {
    expect(standard.sizeOf(1075, 1520)).toEqual({ width: 924, height: 1307 });
    expect(standard.sizeOf(1920, 1080)).toEqual({ width: 1456, height: 819 });
  });

  it("leaves an image that already fits as it is, and never upscales", () => {
    expect(standard.sizeOf(800, 600)).toEqual({ width: 800, height: 600 });
    expect(standard.sizeOf(100, 40)).toEqual({ width: 100, height: 40 });
    expect(new ModelImageSizer(HIGH_RESOLUTION_TIER).sizeOf(300, 300)).toEqual({
      width: 300,
      height: 300,
    });
  });

  it("never passes the token limit or the edge, whatever comes in", () => {
    for (const [w, h] of [
      [5000, 3000],
      [3000, 5000],
      [4000, 4000],
      [9000, 100],
      [24, 9000],
      [2481, 3508],
    ] as const) {
      for (const sizer of [
        standard,
        new ModelImageSizer(HIGH_RESOLUTION_TIER),
        new ModelImageSizer(HIGH_RESOLUTION_TIER, 1568),
      ]) {
        const size = sizer.sizeOf(w, h);
        expect(size.width).toBeLessThanOrEqual(w);
        expect(size.height).toBeLessThanOrEqual(h);
        expect(visualTokensOf(size.width, size.height)).toBeLessThanOrEqual(
          sizer.maxTokens,
        );
        expect(Math.ceil(size.width / 28) * 28).toBeLessThanOrEqual(
          sizer.maxEdge,
        );
        expect(Math.ceil(size.height / 28) * 28).toBeLessThanOrEqual(
          sizer.maxEdge,
        );
      }
    }
  });

  it("sizes an A4 page at 1568 px on the long edge to 2,240 tokens", () => {
    const size = new ModelImageSizer(HIGH_RESOLUTION_TIER, 1568).sizeOf(
      2481,
      3508,
    );
    expect(size.height).toBeLessThanOrEqual(1568);
    expect(visualTokensOf(1109, 1568)).toBe(2240);
  });

  it("never takes a long edge above the tier's", () => {
    expect(new ModelImageSizer(STANDARD_TIER, 2576).maxEdge).toBe(1568);
    expect(new ModelImageSizer(HIGH_RESOLUTION_TIER, 2576).maxEdge).toBe(2576);
  });

  it("refuses a side that is not a whole number of pixels", () => {
    expect(() => standard.sizeOf(0, 10)).toThrow(RangeError);
    expect(() => standard.sizeOf(10.5, 10)).toThrow(RangeError);
  });

  it("chooses the tier from the model id, and the standard one when it is unknown", () => {
    expect(tierOf("claude-opus-5-5")).toBe(HIGH_RESOLUTION_TIER);
    expect(tierOf("claude-sonnet-5-5")).toBe(HIGH_RESOLUTION_TIER);
    expect(tierOf("claude-opus-4-7")).toBe(HIGH_RESOLUTION_TIER);
    expect(tierOf("claude-opus-4-6")).toBe(STANDARD_TIER);
    expect(tierOf("claude-haiku-4-5-20251001")).toBe(STANDARD_TIER);
    expect(tierOf("gemini-2.5-flash")).toBe(STANDARD_TIER);
    expect(tierOf("")).toBe(STANDARD_TIER);
  });
});
