import { describe, expect, it } from "vitest";
import type { PaintedShape } from "./background-behind.js";
import {
  hiddenReasonsOf,
  MAX_STRETCH,
  MIN_ADVANCE,
  TINY_TEXT_POINTS,
  visibleCharactersOf,
  visibleShare,
  type PaintFacts,
} from "./hidden-text.js";

const seen: PaintFacts = {
  fontSize: 12,
  fills: ["#000000"],
  invisible: false,
  unmatched: false,
  box: [0.1, 0.1, 0.2, 0.02],
  horizontalScale: 12,
  verticalScale: 12,
  // Ten characters of about half an em each.
  advance: 60,
  visibleCharacters: 10,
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
        horizontalScale: 1,
        verticalScale: 1,
        advance: 0.1,
        visibleCharacters: 10,
      }),
    ).toEqual([
      "white_text",
      "tiny_text",
      "off_page",
      "invisible_mode",
      "unverified_colour",
      "squeezed_text",
    ]);
  });
});

describe("hiddenReasonsOf: squeezed text", () => {
  it("flags letters stretched out of shape by more than four times, either way round", () => {
    // 12 high: wider than a quarter of that is fine, narrower is squeezed.
    const wide = (along: number) => ({
      ...seen,
      horizontalScale: along,
      advance: along * 10,
    });
    expect(hiddenReasonsOf(wide(12 / MAX_STRETCH))).toEqual([]);
    expect(hiddenReasonsOf(wide(12 / MAX_STRETCH - 0.01))).toEqual([
      "squeezed_text",
    ]);
    expect(hiddenReasonsOf(wide(0.6))).toEqual(["squeezed_text"]);
    // The other way round: stretched wide and low.
    const low = (up: number) => ({
      ...seen,
      verticalScale: up,
      horizontalScale: 12,
    });
    expect(hiddenReasonsOf(low(12 / MAX_STRETCH))).toEqual([]);
    expect(hiddenReasonsOf(low(12 / MAX_STRETCH - 0.01))).toEqual([
      "squeezed_text",
    ]);
  });

  it("flags a scale of nothing along the line, and calls the same scale on both axes plain", () => {
    expect(hiddenReasonsOf({ ...seen, horizontalScale: 0 })).toEqual([
      "squeezed_text",
    ]);
    expect(hiddenReasonsOf({ ...seen, verticalScale: 0 })).toEqual([
      "squeezed_text",
    ]);
    expect(
      hiddenReasonsOf({ ...seen, horizontalScale: 3, verticalScale: 3 }),
    ).toEqual([]);
  });

  it("flags letters that advance less than a tenth of the font size each, and not exactly a tenth", () => {
    const advancing = (share: number) => ({
      ...seen,
      advance: share * seen.fontSize * seen.visibleCharacters,
    });
    expect(hiddenReasonsOf(advancing(MIN_ADVANCE))).toEqual([]);
    expect(hiddenReasonsOf(advancing(MIN_ADVANCE - 0.01))).toEqual([
      "squeezed_text",
    ]);
    // A line of thin letters and stops stays well above it.
    expect(hiddenReasonsOf(advancing(0.2))).toEqual([]);
  });

  it("does not judge a piece with no visible character", () => {
    expect(
      hiddenReasonsOf({
        ...seen,
        advance: 0,
        horizontalScale: 0.1,
        visibleCharacters: 0,
      }),
    ).toEqual([]);
  });

  it("counts a mark or an unseen character as no width to share, so a word with marks is judged by its letters", () => {
    // Four letters and an accent advancing 0.12 em a letter: plain. Counting
    // the accent as a fifth character would put it at 0.096 em, under the line.
    const advance = 0.12 * 12 * 4;
    const letters = visibleCharactersOf("Cafe\u0301");
    expect(
      hiddenReasonsOf({ ...seen, advance, visibleCharacters: letters }),
    ).toEqual([]);
    expect(hiddenReasonsOf({ ...seen, advance, visibleCharacters: 5 })).toEqual(
      ["squeezed_text"],
    );
  });

  it("flags a piece that is out of shape even when it advances normally", () => {
    expect(
      hiddenReasonsOf({ ...seen, horizontalScale: 1, advance: 60 }),
    ).toEqual(["squeezed_text"]);
  });

  // The two numbers written out, so that a test of the rule does not follow the
  // constant when someone moves it.
  it.each<[number, string[]]>([
    [3.9, []],
    [4, []],
    [4.1, ["squeezed_text"]],
  ])(
    "calls letters stretched %s times at 12 points %j, whatever the constants are called",
    (times, reasons) => {
      const along = 12 / times;
      expect(
        hiddenReasonsOf({
          ...seen,
          horizontalScale: along,
          advance: along * 10,
        }),
      ).toEqual(reasons);
    },
  );

  it.each<[number, string[]]>([
    [0.099, ["squeezed_text"]],
    [0.1, []],
    [0.101, []],
  ])(
    "calls letters that advance %s of a font size each %j, for ten characters at 12 points",
    (share, reasons) => {
      expect(hiddenReasonsOf({ ...seen, advance: share * 12 * 10 })).toEqual(
        reasons,
      );
    },
  );

  // The glyph facts catch a squeezed piece that pdf.js joined into plain text:
  // the item's own scale and advance are then the plain piece's.
  it.each<[number, string[]]>([
    [1, []],
    [3.9, []],
    [4, []],
    [4.1, ["squeezed_text"]],
    [1_000_000, ["squeezed_text"]],
  ])(
    "calls a joined item whose widest glyph is stretched %s times %j",
    (glyphStretch, reasons) => {
      expect(hiddenReasonsOf({ ...seen, glyphStretch })).toEqual(reasons);
    },
  );

  it.each<[number | null, string[]]>([
    [null, []],
    [0.101, []],
    [0.1, []],
    [0.099, ["squeezed_text"]],
    [-4, ["squeezed_text"]],
  ])(
    "calls a joined item whose thinnest glyph steps %s of a font size %j",
    (glyphStep, reasons) => {
      expect(hiddenReasonsOf({ ...seen, glyphStep })).toEqual(reasons);
    },
  );

  it("does not judge the glyph facts of a piece with no visible character", () => {
    expect(
      hiddenReasonsOf({
        ...seen,
        visibleCharacters: 0,
        advance: 0,
        glyphStretch: 50,
        glyphStep: 0,
      }),
    ).toEqual([]);
  });
});

describe("visibleCharactersOf", () => {
  it("counts letters, digits and stops", () => {
    expect(visibleCharactersOf("PO-9999")).toBe(7);
    expect(visibleCharactersOf("l i . : ' | 1")).toBe(7);
  });

  it("does not count white space, combining marks or unseen characters", () => {
    expect(visibleCharactersOf("   \t\u00a0")).toBe(0);
    // e and a combining acute accent: one character a person sees.
    expect(visibleCharactersOf("e\u0301")).toBe(1);
    expect(visibleCharactersOf("Cafe\u0301")).toBe(4);
    // A zero width joiner, a zero width space and a soft hyphen.
    expect(visibleCharactersOf("a\u200d\u200bb\u00ad")).toBe(2);
    expect(visibleCharactersOf("\u0301\u200b")).toBe(0);
  });

  it("counts a character outside the first plane once", () => {
    expect(visibleCharactersOf("\u{1d41a}b")).toBe(2);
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
