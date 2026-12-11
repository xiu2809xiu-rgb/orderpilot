import { describe, expect, it } from "vitest";
import type { PaintedShape } from "./background-behind.js";
import {
  hiddenReasonsOf,
  TINY_TEXT_POINTS,
  visibleShare,
  type PaintFacts,
} from "./hidden-text.js";

const seen: PaintFacts = {
  fontSize: 12,
  fills: ["#000000"],
  invisible: false,
  unmatched: false,
  box: [0.1, 0.1, 0.2, 0.02],
};

describe("hiddenReasonsOf", () => {
  it("finds nothing wrong with black 12 point text inside the page", () => {
    expect(hiddenReasonsOf(seen)).toEqual([]);
  });

  it("flags white and near white fills, and leaves a mid grey alone", () => {
    expect(hiddenReasonsOf({ ...seen, fills: ["#ffffff"] })).toEqual([
      "white_text",
    ]);
    expect(hiddenReasonsOf({ ...seen, fills: ["#fcfcfc"] })).toEqual([
      "white_text",
    ]);
    expect(hiddenReasonsOf({ ...seen, fills: ["#f0f0f0"] })).toEqual([
      "white_text",
    ]);
    expect(hiddenReasonsOf({ ...seen, fills: ["#efefef"] })).toEqual([]);
    expect(hiddenReasonsOf({ ...seen, fills: ["#fffff0"] })).toEqual([
      "white_text",
    ]);
    expect(hiddenReasonsOf({ ...seen, fills: ["#ffffee"] })).toEqual([]);
    expect(hiddenReasonsOf({ ...seen, fills: ["#fffe00"] })).toEqual([]);
  });

  it("does not call a colour white that is not a hex colour", () => {
    expect(hiddenReasonsOf({ ...seen, fills: [] })).toEqual([]);
    expect(hiddenReasonsOf({ ...seen, fills: ["white"] })).toEqual([]);
  });

  it("flags text in which any one colour is white, because pdf.js joins black and white runs in one item", () => {
    expect(hiddenReasonsOf({ ...seen, fills: ["#000000", "#ffffff"] })).toEqual(
      ["white_text"],
    );
    expect(hiddenReasonsOf({ ...seen, fills: ["#ffffff", "#000000"] })).toEqual(
      ["white_text"],
    );
    expect(hiddenReasonsOf({ ...seen, fills: ["#000000", "#336699"] })).toEqual(
      [],
    );
  });

  it("flags text whose paint could not be found out", () => {
    expect(hiddenReasonsOf({ ...seen, fills: [], unmatched: true })).toEqual([
      "unverified_colour",
    ]);
  });

  it("flags text under 4 points, and not 4 points itself", () => {
    expect(hiddenReasonsOf({ ...seen, fontSize: 1 })).toEqual(["tiny_text"]);
    expect(
      hiddenReasonsOf({ ...seen, fontSize: TINY_TEXT_POINTS - 0.01 }),
    ).toEqual(["tiny_text"]);
    expect(hiddenReasonsOf({ ...seen, fontSize: TINY_TEXT_POINTS })).toEqual(
      [],
    );
  });

  it("flags text whose box lies mostly outside the page", () => {
    expect(hiddenReasonsOf({ ...seen, box: [1.2, 0.1, 0.1, 0.02] })).toEqual([
      "off_page",
    ]);
    expect(hiddenReasonsOf({ ...seen, box: [0.1, -0.5, 0.1, 0.02] })).toEqual([
      "off_page",
    ]);
    // A third of it inside is still mostly outside.
    expect(hiddenReasonsOf({ ...seen, box: [0.9, 0.1, 0.3, 0.02] })).toEqual([
      "off_page",
    ]);
    // Three quarters inside is seen.
    expect(hiddenReasonsOf({ ...seen, box: [0.9, 0.1, 0.13, 0.02] })).toEqual(
      [],
    );
  });

  it("flags text painted in the invisible render mode", () => {
    expect(hiddenReasonsOf({ ...seen, invisible: true })).toEqual([
      "invisible_mode",
    ]);
  });

  it("lists every reason that applies", () => {
    expect(
      hiddenReasonsOf({
        fontSize: 1,
        fills: ["#ffffff"],
        invisible: true,
        unmatched: true,
        box: [2, 2, 0.1, 0.1],
      }),
    ).toEqual([
      "white_text",
      "tiny_text",
      "off_page",
      "invisible_mode",
      "unverified_colour",
    ]);
  });
});

describe("hiddenReasonsOf: white text on a background", () => {
  const band: PaintedShape = {
    seq: 1,
    box: [0, 0, 100, 100],
    fill: "#0d1a4d",
    backing: true,
  };
  const onBand: PaintFacts = {
    ...seen,
    fills: ["#ffffff"],
    backdrop: {
      box: [10, 10, 50, 22],
      firstSeq: 5,
      lastSeq: 5,
      shapes: [band],
    },
  };

  it("does not call white text hidden when a dark enough background lies behind it", () => {
    expect(hiddenReasonsOf(onBand)).toEqual([]);
  });

  it("still calls it hidden when the background is light, partly behind it, or painted after it", () => {
    const shapes = (over: Partial<PaintedShape>) => ({
      ...onBand,
      backdrop: {
        box: [10, 10, 50, 22] as const,
        firstSeq: 5,
        lastSeq: 5,
        shapes: [{ ...band, ...over }],
      },
    });
    expect(hiddenReasonsOf(shapes({ fill: "#eeeeee" }))).toEqual([
      "white_text",
    ]);
    expect(hiddenReasonsOf(shapes({ box: [0, 0, 30, 100] }))).toEqual([
      "white_text",
    ]);
    expect(hiddenReasonsOf(shapes({ seq: 9 }))).toEqual(["white_text"]);
  });

  it("leaves the other reasons as they are: a background does not make tiny, off-page or unverified text visible", () => {
    expect(
      hiddenReasonsOf({
        ...onBand,
        fontSize: 1,
        unmatched: true,
        invisible: true,
      }),
    ).toEqual(["tiny_text", "invisible_mode", "unverified_colour"]);
  });

  it("sweeps the shapes under an item once, however many white colours the item holds", () => {
    const work = { left: 100_000 };
    const backdrop = { ...onBand.backdrop, work } as NonNullable<
      PaintFacts["backdrop"]
    >;
    expect(
      hiddenReasonsOf({ ...onBand, backdrop, fills: ["#ffffff"] }),
    ).toEqual([]);
    const spentOnce = 100_000 - work.left;
    expect(spentOnce).toBeGreaterThan(0);
    work.left = 100_000;
    expect(
      hiddenReasonsOf({
        ...onBand,
        backdrop,
        fills: ["#ffffff", "#fefefe", "#fdfdfd", "#fcfcfc"],
      }),
    ).toEqual([]);
    expect(100_000 - work.left).toBe(spentOnce);
  });

  it("asks of every white colour in an item, so one black and white item needs its background for the white", () => {
    expect(
      hiddenReasonsOf({ ...onBand, fills: ["#000000", "#ffffff"] }),
    ).toEqual([]);
    expect(
      hiddenReasonsOf({
        ...onBand,
        backdrop: undefined,
        fills: ["#000000", "#ffffff"],
      }),
    ).toEqual(["white_text"]);
  });
});

describe("visibleShare", () => {
  it("is 1 inside, 0 outside, and the overlapping share across an edge", () => {
    expect(visibleShare([0.2, 0.2, 0.1, 0.1])).toBeCloseTo(1);
    expect(visibleShare([1.1, 0.2, 0.1, 0.1])).toBe(0);
    expect(visibleShare([0.95, 0.2, 0.1, 0.1])).toBeCloseTo(0.5);
    expect(visibleShare([-0.05, -0.05, 0.1, 0.1])).toBeCloseTo(0.25);
  });

  it("is 0 for a box with no area", () => {
    expect(visibleShare([0.2, 0.2, 0, 0.1])).toBe(0);
    expect(visibleShare([0.2, 0.2, 0.1, 0])).toBe(0);
  });
});
