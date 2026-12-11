import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  hasBackground,
  MAX_BACKGROUND_WORK,
  MAX_SHAPES_PER_ITEM,
  type Backdrop,
  type PaintedShape,
  type UserBox,
} from "./background-behind.js";

const WHITE = "#ffffff";
const NAVY = "#0d1a4d";
/** A 100 by 10 item at (100, 100): an area of 1000, so shares come out in round numbers. */
const ITEM: UserBox = [100, 100, 200, 110];

const shape = (
  seq: number,
  box: UserBox,
  fill: string | null = NAVY,
  backing = true,
): PaintedShape => ({ seq, box, fill, backing });

const behind = (shapes: PaintedShape[], over: Partial<Backdrop> = {}) =>
  hasBackground(WHITE, {
    box: ITEM,
    firstSeq: 10,
    lastSeq: 10,
    shapes,
    ...over,
  });

describe("contrastRatio", () => {
  it("is 21 for black on white, 1 for a colour on itself, and the same either way round", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#336699", "#336699")).toBeCloseTo(1, 5);
    expect(contrastRatio("#ffffff", NAVY)).toBeCloseTo(
      contrastRatio(NAVY, "#ffffff"),
      10,
    );
  });
});

describe("hasBackground: how much of the box is covered", () => {
  it("is true when one plain dark shape covers the whole box", () => {
    expect(behind([shape(1, [90, 90, 210, 120])])).toBe(true);
  });

  it("is true at exactly 90% and false just under it", () => {
    // The shape covers x from 100 to 190 of the item's 100: 90%.
    expect(behind([shape(1, [0, 0, 190, 200])])).toBe(true);
    expect(behind([shape(1, [0, 0, 189.9, 200])])).toBe(false);
  });

  it("is false when there is no shape, or none reaches the box", () => {
    expect(behind([])).toBe(false);
    expect(behind([shape(1, [300, 300, 400, 400])])).toBe(false);
    // Touching along an edge is not covering.
    expect(behind([shape(1, [200, 100, 300, 110])])).toBe(false);
  });

  it("adds up pieces: two shapes side by side that together cover the box", () => {
    expect(
      behind([shape(1, [0, 0, 150, 200]), shape(2, [150, 0, 300, 200])]),
    ).toBe(true);
  });

  it("subtracts what a later shape paints over: a white one over half of the band leaves half", () => {
    const band = shape(1, [90, 90, 210, 120]);
    const wipe = shape(2, [100, 100, 150, 110], WHITE);
    expect(behind([band, wipe])).toBe(false);
    // A sliver of 5% over the band leaves 95%.
    expect(behind([band, shape(2, [100, 100, 105, 110], WHITE)])).toBe(true);
  });

  it("lets a later dark shape make up for an earlier one a light one covered", () => {
    const band = shape(1, [90, 90, 210, 120]);
    const wipe = shape(2, [100, 100, 150, 110], WHITE);
    const again = shape(3, [100, 100, 150, 110], NAVY);
    expect(behind([band, wipe, again])).toBe(true);
  });
});

describe("hasBackground: the contrast edge", () => {
  it("needs 3:1 between the text and the shape", () => {
    // #949494 is 3.03:1 on white and the next grey, #959595, is 2.99:1.
    expect(contrastRatio(WHITE, "#949494")).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(WHITE, "#959595")).toBeLessThan(3);
    expect(behind([shape(1, [0, 0, 300, 300], "#949494")])).toBe(true);
    expect(behind([shape(1, [0, 0, 300, 300], "#959595")])).toBe(false);
    expect(behind([shape(1, [0, 0, 300, 300], "#eeeeee")])).toBe(false);
  });

  it("does not count a shape whose colour is unknown", () => {
    expect(behind([shape(1, [0, 0, 300, 300], null)])).toBe(false);
    expect(behind([shape(1, [0, 0, 300, 300], "navy")])).toBe(false);
  });
});

describe("hasBackground: what counts as a background", () => {
  it("does not count a shape that is not plainly painted, but it still covers what is beneath it", () => {
    const dark = shape(1, [0, 0, 300, 300]);
    expect(behind([shape(1, [0, 0, 300, 300], NAVY, false)])).toBe(false);
    expect(behind([dark, shape(2, [0, 0, 300, 300], null, false)])).toBe(false);
  });

  it("ignores a shape painted after the text, and one painted between its first and last glyph only covers", () => {
    const dark = shape(20, [0, 0, 300, 300]);
    expect(behind([dark], { firstSeq: 10, lastSeq: 10 })).toBe(false);
    expect(behind([dark], { firstSeq: 10, lastSeq: 30 })).toBe(false);
    expect(behind([dark], { firstSeq: 30, lastSeq: 30 })).toBe(true);
    // Painted before the first glyph, then wiped between the glyphs.
    const band = shape(1, [0, 0, 300, 300]);
    const wipe = shape(20, [0, 0, 300, 300], WHITE);
    expect(behind([band, wipe], { firstSeq: 10, lastSeq: 30 })).toBe(false);
    // Painted after the last glyph: not looked at, so the band still counts.
    expect(behind([band, wipe], { firstSeq: 10, lastSeq: 10 })).toBe(true);
  });

  it("gives up on a page too busy to prove anything about", () => {
    const many = Array.from({ length: MAX_SHAPES_PER_ITEM + 1 }, (_, n) =>
      shape(n + 1, [0, 0, 300, 300]),
    );
    const late = { firstSeq: 1_000, lastSeq: 1_000 };
    expect(behind(many, late)).toBe(false);
    expect(behind(many.slice(1), late)).toBe(true);
  });

  it("is false for text that is not a plain colour, or a box with no area", () => {
    const dark = shape(1, [0, 0, 300, 300]);
    expect(
      hasBackground("white", {
        box: ITEM,
        firstSeq: 5,
        lastSeq: 5,
        shapes: [dark],
      }),
    ).toBe(false);
    expect(
      hasBackground(WHITE, {
        box: [100, 100, 100, 110],
        firstSeq: 5,
        lastSeq: 5,
        shapes: [dark],
      }),
    ).toBe(false);
  });
});

describe("hasBackground: the cost of the sweep", () => {
  /** A dark band under the item, and this many hairlines each way across it, every one on its own coordinate. */
  const hairlines = (each: number): PaintedShape[] => [
    shape(1, [0, 0, 300, 300]),
    ...Array.from({ length: each }, (_, n) =>
      shape(2 + n, [101 + n * 3, 0, 101.01 + n * 3, 300], WHITE, false),
    ),
    ...Array.from({ length: each }, (_, n) =>
      shape(40 + n, [0, 101 + n * 0.25, 300, 101.01 + n * 0.25], WHITE, false),
    ),
  ];

  it("gives up on an item crossed by so many hairlines that the sweep would take thousands of times the usual work", () => {
    // 31 each way and the band are 63 shapes: under the shape limit, but the
    // cut is about 64 by 64 cells of 63 shapes, far over the work limit.
    const crossed = hairlines(31);
    expect(crossed.length).toBeLessThanOrEqual(MAX_SHAPES_PER_ITEM);
    const work = { left: 10 * MAX_BACKGROUND_WORK };
    expect(behind(crossed, { firstSeq: 1_000, lastSeq: 1_000, work })).toBe(
      false,
    );
    // Refusing costs nothing from the page's allowance.
    expect(work.left).toBe(10 * MAX_BACKGROUND_WORK);
  });

  it("still finds an ordinary band, and spends a few hundred steps of the page's allowance on it", () => {
    const work = { left: MAX_BACKGROUND_WORK };
    expect(behind([shape(1, [90, 90, 210, 120])], { work })).toBe(true);
    expect(work.left).toBeLessThan(MAX_BACKGROUND_WORK);
    expect(MAX_BACKGROUND_WORK - work.left).toBeLessThan(1_000);
  });

  it("stops trusting items once the page's allowance is spent", () => {
    const band = shape(1, [90, 90, 210, 120]);
    expect(behind([band], { work: { left: 0 } })).toBe(false);
    expect(behind([band], { work: { left: 1_000 } })).toBe(true);
  });
});
