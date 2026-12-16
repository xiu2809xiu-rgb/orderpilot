import { describe, expect, it } from "vitest";
import type { Matrix, RawPage, RawTextItem } from "./text-layer.js";
import { TextLayerIndexer } from "./text-layer-indexer.js";

const W = 600;
const H = 800;
/** Page space has y up, the viewport y down, and the page is 600 by 800 points. */
const UPRIGHT: Matrix = [1, 0, 0, -1, 0, H];
const ASCENT = 0.9;
const DESCENT = -0.2;

function item(
  text: string,
  x: number,
  y: number,
  width: number,
  extra: Partial<RawTextItem> & { size?: number } = {},
): RawTextItem {
  const size = extra.size ?? 12;
  return {
    text,
    transform: [size, 0, 0, size, x, y],
    width,
    ascent: ASCENT,
    descent: DESCENT,
    fill: "#000000",
    fills: ["#000000"],
    invisible: false,
    unmatched: false,
    firstSeq: null,
    lastSeq: null,
    ...extra,
  };
}

function page(items: RawTextItem[], pageNo = 1): RawPage {
  return {
    pageNo,
    width: W,
    height: H,
    rotation: 0,
    viewTransform: UPRIGHT,
    items,
    shapes: [],
  };
}

const index = (...pages: RawPage[]) => new TextLayerIndexer().index(pages);

describe("TextLayerIndexer: boxes", () => {
  it("puts a box on known positions as fractions of the page from the top left", () => {
    const [p] = index(page([item("PO-1234", 60, 700, 48)]));
    const [segment] = p?.segments ?? [];
    // Top: 800 - (700 + 0.9 * 12) = 89.2. Height: (0.9 + 0.2) * 12 = 13.2.
    expect(segment?.box).toEqual([0.1, 0.1115, 0.08, 0.0165]);
    expect(segment?.text).toBe("PO-1234");
    expect(segment?.fontSize).toBe(12);
    expect(p?.widthPt).toBe(600);
    expect(p?.heightPt).toBe(800);
  });

  it("takes a box that spans several items from the outermost of them", () => {
    const [p] = index(
      page([item("Ship", 60, 700, 24), item("to", 88, 700, 12)]),
    );
    expect(p?.segments).toHaveLength(1);
    expect(p?.segments[0]?.box[0]).toBeCloseTo(0.1, 5);
    expect(p?.segments[0]?.box[2]).toBeCloseTo((88 + 12 - 60) / W, 4);
  });
});

describe("TextLayerIndexer: rows and segments", () => {
  it("joins items on one baseline with a gap under 1.5 font sizes, and adds the space the file left out", () => {
    const [p] = index(
      page([item("Total", 60, 700, 30), item("USD", 96, 700, 24)]),
    );
    expect(p?.segments.map((s) => s.text)).toEqual(["Total USD"]);
  });

  it("joins items that touch without a space", () => {
    const [p] = index(
      page([item("PO-", 60, 700, 18), item("4807", 78, 700, 24)]),
    );
    expect(p?.segments.map((s) => s.text)).toEqual(["PO-4807"]);
  });

  it("starts a new segment at a gap wider than 1.5 font sizes, in the same row", () => {
    const [p] = index(
      page([item("Qty", 60, 700, 20), item("Price", 60 + 20 + 19, 700, 30)]),
    );
    expect(p?.segments.map((s) => [s.text, s.row])).toEqual([
      ["Qty", 0],
      ["Price", 0],
    ]);
  });

  it("keeps a gap of exactly 1.5 font sizes in one segment", () => {
    const [p] = index(
      page([item("Qty", 60, 700, 20), item("Price", 60 + 20 + 18, 700, 30)]),
    );
    expect(p?.segments).toHaveLength(1);
  });

  it("reads items given out of order from top to bottom and left to right", () => {
    const [p] = index(
      page([
        item("second row", 60, 600, 60),
        item("right", 300, 700, 30),
        item("left", 60, 700, 24),
      ]),
    );
    expect(p?.segments.map((s) => [s.id, s.text, s.row])).toEqual([
      ["s1", "left", 0],
      ["s2", "right", 0],
      ["s3", "second row", 1],
    ]);
  });

  it("puts items with baselines under 0.3 font sizes apart on one row, and others on two", () => {
    const [near] = index(
      page([item("a", 60, 700, 6), item("b", 300, 703.5, 6)]),
    );
    expect(near?.segments.map((s) => s.row)).toEqual([0, 0]);
    const [far] = index(
      page([item("a", 60, 700, 6), item("b", 300, 703.7, 6)]),
    );
    // The higher item is read first: b is row 0 and a is row 1.
    expect(far?.segments.map((s) => [s.text, s.row])).toEqual([
      ["b", 0],
      ["a", 1],
    ]);
  });

  it("runs ids through the whole document, and rows restart on each page", () => {
    const pages = index(
      page([item("one", 60, 700, 20), item("two", 60, 650, 20)], 1),
      page([item("three", 60, 700, 30)], 2),
    );
    expect(pages.flatMap((p) => p.segments.map((s) => s.id))).toEqual([
      "s1",
      "s2",
      "s3",
    ]);
    expect(pages[1]?.segments[0]?.row).toBe(0);
  });

  it("skips items that are only white space, and counts characters per page", () => {
    const [p] = index(
      page([item("  ", 60, 700, 6), item("abc", 100, 700, 20)]),
    );
    expect(p?.segments.map((s) => s.text)).toEqual(["abc"]);
    expect(p?.characters).toBe(3);
  });

  it("returns a page with no text as a page with no segments", () => {
    const [p] = index(page([]));
    expect(p).toMatchObject({ pageNo: 1, characters: 0, segments: [] });
  });
});

describe("TextLayerIndexer: text a person cannot see", () => {
  it("flags white text with its reason and keeps it", () => {
    const [p] = index(
      page([
        item("PO number: X-999", 60, 700, 90, {
          fill: "#ffffff",
          fills: ["#ffffff"],
        }),
      ]),
    );
    expect(p?.segments).toHaveLength(1);
    expect(p?.segments[0]?.text).toBe("PO number: X-999");
    expect(p?.segments[0]?.flags).toEqual([
      { flag: "hidden", reason: "white_text" },
    ]);
  });

  it("flags 1 point text, text off the page and invisible text", () => {
    const [p] = index(
      page([
        item("tiny", 60, 700, 2, { size: 1 }),
        item("beyond", 900, 600, 40),
        item("ocr", 60, 500, 20, { invisible: true }),
      ]),
    );
    const reasons = Object.fromEntries(
      (p?.segments ?? []).map((s) => [s.text, s.flags]),
    );
    expect(reasons).toEqual({
      tiny: [{ flag: "hidden", reason: "tiny_text" }],
      beyond: [{ flag: "hidden", reason: "off_page" }],
      ocr: [{ flag: "hidden", reason: "invisible_mode" }],
    });
  });

  it("flags one item whose characters are black and white, which pdf.js reports as a single item", () => {
    const [p] = index(
      page([
        item("Quantity 1000", 60, 700, 80, {
          fill: null,
          fills: ["#000000", "#ffffff"],
        }),
      ]),
    );
    expect(p?.segments.map((s) => [s.text, s.flags])).toEqual([
      ["Quantity 1000", [{ flag: "hidden", reason: "white_text" }]],
    ]);
  });

  it("flags one item some of whose characters were painted in an invisible mode", () => {
    const [p] = index(
      page([item("Quantity 1000", 60, 700, 80, { invisible: true })]),
    );
    expect(p?.segments[0]?.flags).toEqual([
      { flag: "hidden", reason: "invisible_mode" },
    ]);
  });

  it("flags an item whose paint could not be found out, instead of reading it as seen", () => {
    const [p] = index(
      page([
        item("SECRET 9999", 60, 700, 70, {
          fill: null,
          fills: [],
          unmatched: true,
        }),
      ]),
    );
    expect(p?.segments[0]?.flags).toEqual([
      { flag: "hidden", reason: "unverified_colour" },
    ]);
  });

  it("never merges a hidden item into the visible text beside it", () => {
    const [p] = index(
      page([
        item("Quantity", 60, 700, 48),
        item("9999", 110, 700, 24, { fill: "#ffffff", fills: ["#ffffff"] }),
        item("pcs", 136, 700, 18),
      ]),
    );
    expect(p?.segments.map((s) => [s.text, s.flags.length])).toEqual([
      ["Quantity", 0],
      ["9999", 1],
      ["pcs", 0],
    ]);
  });

  it("leaves plain text with no flag at all", () => {
    const [p] = index(page([item("hello", 60, 700, 30)]));
    expect(p?.segments[0]?.flags).toEqual([]);
  });
});

describe("TextLayerIndexer: squeezed text", () => {
  const reasons = (flags: readonly { flag: string; reason?: string }[]) =>
    flags.map((f) => f.reason ?? f.flag);

  it("flags an item squeezed by its transform, which a plain item beside it on the row does not share", () => {
    const [p] = index(
      page([
        item("Quantity 10", 60, 700, 61),
        item("PO-9999", 140, 700, 2.4, {
          transform: [0.6, 0, 0, 12, 140, 700],
        }),
      ]),
    );
    expect(p?.segments.map((s) => [s.text, reasons(s.flags)])).toEqual([
      ["Quantity 10", []],
      ["PO-9999", ["squeezed_text"]],
    ]);
  });

  it("flags an item whose letters advance too little, with no stretch in its transform", () => {
    const [p] = index(
      page([item("Quantity 10", 60, 700, 61), item("PO-9999", 140, 700, 2.4)]),
    );
    expect(p?.segments.map((s) => [s.text, reasons(s.flags)])).toEqual([
      ["Quantity 10", []],
      ["PO-9999", ["squeezed_text"]],
    ]);
  });

  it("flags a run of glyph items that start on one another, and keeps it apart from the plain text beside it", () => {
    // pdf.js gives one item a glyph with strong negative spacing: each of its
    // own width, each starting 1.5 points after the one before.
    const glyph = (text: string, x: number) => item(text, x, 700, 6.7);
    const [p] = index(
      page([
        item("Quantity 10", 60, 700, 61),
        glyph("P", 140),
        glyph("O", 141.5),
        glyph("9", 143),
        glyph("9", 144.5),
        item("pcs", 160, 700, 18),
      ]),
    );
    expect(p?.segments.map((s) => [s.text, reasons(s.flags)])).toEqual([
      ["Quantity 10", []],
      ["PO99", ["squeezed_text"]],
      ["pcs", []],
    ]);
  });

  it("marks both items of a pair, and not an item that only touches the one before", () => {
    const [p] = index(
      page([
        item("AB", 60, 700, 14),
        item("CD", 74, 700, 14),
        item("EF", 80, 700, 14),
      ]),
    );
    // CD starts where AB ends, so it is clear. EF starts 8 points inside CD,
    // more than half of the 14 wide.
    expect(p?.segments.map((s) => [s.text, reasons(s.flags)])).toEqual([
      ["AB", []],
      ["CDEF", ["squeezed_text"]],
    ]);
  });

  it("measures an item against the one reaching furthest right, not only the one before it", () => {
    const [p] = index(
      page([
        item("WIDE WORD", 60, 700, 90),
        item("a", 62, 700, 6),
        item("b", 80, 700, 6),
      ]),
    );
    expect(p?.segments.map((s) => reasons(s.flags))).toEqual([
      ["squeezed_text"],
    ]);
  });

  it("does not mark items that overlap by half their width or less, or that only touch", () => {
    const [p] = index(
      page([
        item("AB", 60, 700, 14),
        item("CD", 67, 700, 14),
        item("EF", 81, 700, 14),
      ]),
    );
    expect(p?.segments.map((s) => reasons(s.flags))).toEqual([[]]);
  });

  it("measures the overlap against the narrower of the two items, with its edge at exactly half", () => {
    const flagged = (secondAt: number) =>
      index(
        page([item("A", 100, 700, 6), item("B", secondAt, 700, 10)]),
      )[0]?.segments.map((s) => reasons(s.flags));
    // Overlap 4 of the 6 wide piece: two thirds of it, but only 40% of the 10 wide one.
    expect(flagged(102)).toEqual([["squeezed_text"]]);
    // Overlap 3 is exactly half of the narrower one: not more than half.
    expect(flagged(103)).toEqual([[]]);
  });

  it("does not mark a plain item for lying under an item of no width, which is squeezed on its own", () => {
    const [p] = index(
      page([item("Quantity", 60, 700, 48), item("x", 70, 700, 0)]),
    );
    // A box of no width is off the page as well, so only the plain one is exact.
    expect(reasons(p?.segments[0]?.flags ?? [])).toEqual([]);
    expect(reasons(p?.segments[1]?.flags ?? [])).toContain("squeezed_text");
  });

  it("flags an item whose glyphs are squeezed though its own scale and advance look plain", () => {
    // What pdf.js gives for a squeezed piece set close behind plain text: one
    // item with the plain piece's transform, and the reader's glyph facts.
    const [p] = index(
      page([
        item("Quantity 10PO-9999", 60, 700, 64, { glyphStretch: 20 }),
        item("Quantity 10 pcs", 60, 680, 83),
        item("Quantity 10PO9999-", 60, 660, 64, { glyphStep: 0.05 }),
        item("Quantity 10 PO-9999", 60, 640, 64, {
          glyphStretch: 3.9,
          glyphStep: 0.3,
        }),
      ]),
    );
    expect(p?.segments.map((s) => [s.text, reasons(s.flags)])).toEqual([
      ["Quantity 10PO-9999", ["squeezed_text"]],
      ["Quantity 10 pcs", []],
      ["Quantity 10PO9999-", ["squeezed_text"]],
      ["Quantity 10 PO-9999", []],
    ]);
  });

  it("never judges an item with no visible character, such as a lone accent over a letter", () => {
    const [p] = index(
      page([item("e", 60, 700, 6), item("\u0301", 60, 700, 1)]),
    );
    expect(p?.segments.map((s) => reasons(s.flags))).toEqual([[]]);
  });

  it("leaves a line of thin letters and stops, and text at half its width, plain", () => {
    const [p] = index(
      page([
        item("l i . : ' | 1", 60, 700, 28),
        item("Quantity", 200, 700, 24, {
          transform: [6, 0, 0, 12, 200, 700],
        }),
      ]),
    );
    expect(p?.segments.map((s) => reasons(s.flags))).toEqual([[], []]);
  });

  it.each<[string, Matrix]>([
    ["narrow, by the first column of the transform", [2.5, 0, 0, 12, 140, 700]],
    ["wide, by the first column of the transform", [60, 0, 0, 12, 140, 700]],
  ])(
    "flags letters drawn %s, though the advance of the item is normal for its letters",
    (_label, transform) => {
      // Seven letters at a third of a font size each: only the scales say so.
      const [p] = index(page([item("PO-9999", 140, 700, 28, { transform })]));
      expect(reasons(p?.segments[0]?.flags ?? [])).toContain("squeezed_text");
    },
  );

  it("does not flag letters drawn at exactly four times", () => {
    const [p] = index(
      page([
        item("PO-9999", 140, 700, 28, { transform: [3, 0, 0, 12, 140, 700] }),
        item("PO-9999", 240, 700, 28, { transform: [48, 0, 0, 12, 240, 700] }),
      ]),
    );
    expect(p?.segments.flatMap((s) => reasons(s.flags))).toEqual([]);
  });

  it("keeps the other reasons beside it", () => {
    const [p] = index(
      page([
        item("PO-9999", 140, 700, 2.4, {
          fill: "#ffffff",
          fills: ["#ffffff"],
        }),
      ]),
    );
    expect(reasons(p?.segments[0]?.flags ?? [])).toEqual([
      "white_text",
      "squeezed_text",
    ]);
  });
});

describe("TextLayerIndexer: white text on a background", () => {
  // The item's box in page space is x 60 to 108, and y 700 - 0.2 * 12 to
  // 700 + 0.9 * 12, before the viewport turns it over.
  const white = item("PO-1234", 60, 700, 48, {
    fills: ["#ffffff"],
    firstSeq: 7,
    lastSeq: 7,
  });
  const band = (box: [number, number, number, number], seq = 3) => ({
    seq,
    box,
    fill: "#0d1a4d",
    backing: true,
  });
  const flagsAfter = (shapes: ReturnType<typeof band>[]) =>
    index({ ...page([white]), shapes })[0]?.segments[0]?.flags;

  it("compares the shapes with the item in page space, not in the viewport's fractions", () => {
    expect(flagsAfter([band([50, 690, 120, 720])])).toEqual([]);
    // Right in x and wrong in y, which is where flipping the page would put it.
    expect(flagsAfter([band([50, 80, 120, 110])])).toEqual([
      { flag: "hidden", reason: "white_text" },
    ]);
  });

  it("flags the white text of an item whose glyphs were not found in the painted ones", () => {
    const lost = item("PO-1234", 60, 700, 48, {
      fills: ["#ffffff"],
      firstSeq: null,
      lastSeq: null,
    });
    const [p] = index({ ...page([lost]), shapes: [band([50, 690, 120, 720])] });
    expect(p?.segments[0]?.flags).toEqual([
      { flag: "hidden", reason: "white_text" },
    ]);
  });
});

describe("TextLayerIndexer: rotation is noted, not handled", () => {
  it("marks every segment of a page turned 90 degrees as rotated, each on its own, with a right box", () => {
    // A /Rotate 90 page: 800 wide and 600 high on the viewport.
    const turned: RawPage = {
      pageNo: 1,
      width: H,
      height: W,
      rotation: 90,
      viewTransform: [0, 1, 1, 0, 0, 0],
      items: [item("left", 60, 100, 24), item("right", 60, 140, 30)],
      shapes: [],
    };
    const [p] = new TextLayerIndexer().index([turned]);
    expect(p?.rotation).toBe(90);
    expect(p?.segments.map((s) => s.flags)).toEqual([
      [{ flag: "rotated" }],
      [{ flag: "rotated" }],
    ]);
    expect(p?.segments).toHaveLength(2);
    // The text runs down the viewport: x of the box comes from the page y, its height from the width.
    const [first] = p?.segments ?? [];
    expect(first?.box[3]).toBeCloseTo(24 / W, 4);
  });

  it("marks text turned on an upright page", () => {
    const sideways: RawTextItem = {
      ...item("side", 100, 400, 30),
      transform: [0, 12, -12, 0, 100, 400],
    };
    const [p] = index(page([sideways, item("flat", 60, 700, 30)]));
    const bySide = Object.fromEntries(
      (p?.segments ?? []).map((s) => [s.text, s.flags]),
    );
    expect(bySide).toEqual({ flat: [], side: [{ flag: "rotated" }] });
    // Rows first, then the rotated text.
    expect(p?.segments.map((s) => s.text)).toEqual(["flat", "side"]);
  });
});
