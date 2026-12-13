import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type Ops = Record<string, number>;
interface Glyph {
  unicode: string;
  width: number;
  /** Set on a glyph of a vertical font: its pen moves down the line, not along it. */
  vmetric?: number[];
}
interface Painted {
  ch: string;
  stretch: number | null;
  step: number | null;
}
type Walk = (
  list: { fnArray: number[]; argsArray: unknown[] },
  ops: Ops,
  isType3Font: (id: string) => boolean,
) => { painted: Painted[] };

const load = async (): Promise<{ walk: Walk; ops: Ops }> => {
  const mod = (await import(
    pathToFileURL(resolve(import.meta.dirname, "pdf-page-paint.mjs")).href
  )) as { walkPaint: Walk };
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as {
    OPS: Ops;
  };
  return { walk: mod.walkPaint, ops: pdfjs.OPS };
};

/** A glyph for each character: 556 thousandths of the font size wide, and a mark none. */
const glyphs = (text: string): Glyph[] =>
  Array.from(text, (unicode) => ({
    unicode,
    width: { l: 222, "9": 556, "́": 0 }[unicode] ?? 556,
  }));

/** The painted characters of a page that is the operators `steps`, in a 12 point Type 1 font. */
const paintedBy = async (
  steps: (ops: Ops) => [string, unknown][],
  type3 = false,
): Promise<Painted[]> => {
  const { walk, ops } = await load();
  const list = steps(ops).map(([name, args]): [number, unknown] => [
    ops[name] ?? Number.NaN,
    args,
  ]);
  return walk(
    {
      fnArray: list.map(([op]) => op),
      argsArray: list.map(([, args]) => args),
    },
    ops,
    () => type3,
  ).painted;
};

const font: [string, unknown] = ["setFont", ["f1", 12]];

describe("walkPaint: how squeezed each glyph is, from the text state", () => {
  it("reads Tz as a stretch of the letters and leaves the step unscaled", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setHScale", [5]],
      ["showText", [glyphs("99")]],
    ]);
    expect(painted).toHaveLength(2);
    for (const p of painted) {
      expect(p.stretch).toBeCloseTo(20, 8);
      // 556 thousandths of the font size, with no scaling in it.
      expect(p.step).toBeCloseTo(0.556, 8);
    }
  });

  it("reads the x scale of the text matrix, given as a typed array as pdf.js does", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setTextMatrix", [new Float32Array([0.25, 0, 0, 1, 50, 700])]],
      ["showText", [glyphs("9")]],
    ]);
    expect(painted[0]?.stretch).toBeCloseTo(4, 8);
  });

  it("reads negative character spacing as a step of a fraction of the font size", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setCharSpacing", [-6.5]],
      ["showText", [glyphs("9")]],
    ]);
    // (0.556 * 12 - 6.5) / 12
    expect(painted[0]?.step).toBeCloseTo(0.0143333, 6);
    expect(painted[0]?.stretch).toBe(1);
  });

  it("brings the text state back at a restore, and the text matrix back to the identity at the next text object", async () => {
    const painted = await paintedBy(() => [
      ["save", null],
      ["beginText", null],
      font,
      ["setHScale", [5]],
      ["setTextMatrix", [[0.05, 0, 0, 1, 0, 0]]],
      ["showText", [glyphs("9")]],
      ["endText", null],
      ["restore", null],
      ["beginText", null],
      ["showText", [glyphs("9")]],
    ]);
    expect(painted).toHaveLength(2);
    expect(painted[0]?.stretch).toBeCloseTo(400, 6);
    expect(painted[1]?.stretch).toBe(1);
  });

  it("starts a new text object with the identity matrix, though the scaling of Tz stays in force", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setHScale", [50]],
      ["setTextMatrix", [[0.05, 0, 0, 1, 0, 0]]],
      ["showText", [glyphs("9")]],
      ["endText", null],
      ["beginText", null],
      ["showText", [glyphs("9")]],
    ]);
    expect(painted[0]?.stretch).toBeCloseTo(40, 6);
    expect(painted[1]?.stretch).toBeCloseTo(2, 8);
  });

  it("gives a mark and a character it cannot see no fact of their own, and no step to a Type 3 font", async () => {
    const marked = await paintedBy(() => [
      ["beginText", null],
      font,
      ["showText", [glyphs("é")]],
    ]);
    expect(
      marked.map((p) => [p.ch, p.stretch !== null, p.step !== null]),
    ).toEqual([
      ["e", true, true],
      ["́", false, false],
    ]);
    const procedure = await paintedBy(
      () => [["beginText", null], font, ["showText", [glyphs("9")]]],
      true,
    );
    expect(procedure[0]?.step).toBeNull();
    expect(procedure[0]?.stretch).toBe(1);
  });

  it("gives no fact when the page's own numbers are not numbers", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setHScale", ["wide"]],
      ["showText", [glyphs("9")]],
    ]);
    expect(painted[0]).toMatchObject({ stretch: null, step: null });
  });
});

describe("walkPaint: what the current matrix and the text state hand to a glyph", () => {
  it("reads a squeeze that the current matrix puts on the text, with the text matrix plain", async () => {
    const painted = await paintedBy(() => [
      ["transform", [0.05, 0, 0, 1, 0, 0]],
      ["beginText", null],
      font,
      ["showText", [glyphs("99")]],
    ]);
    expect(painted).toHaveLength(2);
    for (const p of painted) expect(p.stretch).toBeCloseTo(20, 8);
  });

  it("multiplies the current matrix by the text matrix, so that two squeezes on the same side add up", async () => {
    const painted = await paintedBy(() => [
      ["transform", [0.5, 0, 0, 1, 0, 0]],
      ["beginText", null],
      font,
      ["setTextMatrix", [[0.5, 0, 0, 1, 0, 0]]],
      ["showText", [glyphs("9")]],
    ]);
    expect(painted[0]?.stretch).toBeCloseTo(4, 8);
  });

  it("gives a stretch beyond any real one when Tz is nothing, or the text matrix has no height", async () => {
    const noWidth = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setHScale", [0]],
      ["showText", [glyphs("9")]],
    ]);
    expect(noWidth[0]?.stretch).toBe(1_000_000);
    const noHeight = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setTextMatrix", [[1, 0, 0, 0, 50, 700]]],
      ["showText", [glyphs("9")]],
    ]);
    expect(noHeight[0]?.stretch).toBe(1_000_000);
  });

  it("caps a stretch that would not fit in JSON", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setTextMatrix", [[1e-300, 0, 0, 1, 0, 0]]],
      ["showText", [glyphs("9")]],
    ]);
    expect(painted[0]?.stretch).toBe(1_000_000);
  });

  it("reads a negative Tz and a negative font size as their size", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      ["setFont", ["f1", -12]],
      ["setHScale", [-20]],
      ["showText", [glyphs("9")]],
    ]);
    expect(painted[0]?.stretch).toBeCloseTo(5, 8);
    expect(painted[0]?.step).toBeCloseTo(0.556, 8);
  });

  it("gives no fact for a text matrix that is not a matrix", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setTextMatrix", [[1, 2, 3]]],
      ["showText", [glyphs("9")]],
    ]);
    expect(painted[0]).toMatchObject({ stretch: null, step: null });
  });

  it("gives a glyph of a vertical font no step, since its pen moves down the line", async () => {
    const vertical: Glyph = { unicode: "9", width: 556, vmetric: [1, 2, 3] };
    const painted = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setCharSpacing", [-6.5]],
      ["showText", [[vertical]]],
    ]);
    expect(painted[0]?.step).toBeNull();
    expect(painted[0]?.stretch).toBe(1);
  });

  it("brings back the character spacing and the font size that were set inside a save", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setCharSpacing", [-3]],
      ["save", null],
      ["setCharSpacing", [-6.5]],
      ["setFont", ["f1", 6]],
      ["showText", [glyphs("9")]],
      ["restore", null],
      ["showText", [glyphs("9")]],
    ]);
    // (0.556 * 6 - 6.5) / 6, then (0.556 * 12 - 3) / 12
    expect(painted[0]?.step).toBeCloseTo(-0.5273333, 6);
    expect(painted[1]?.step).toBeCloseTo(0.306, 6);
  });

  it("keeps the character spacing and the font from the end of one text object into the next", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setCharSpacing", [-3]],
      ["showText", [glyphs("9")]],
      ["endText", null],
      ["beginText", null],
      ["showText", [glyphs("9")]],
    ]);
    expect(painted[0]?.step).toBeCloseTo(0.306, 6);
    expect(painted[1]?.step).toBeCloseTo(0.306, 6);
  });

  it("reads the font size of a graphics state that sets the font", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      ["setGState", [[["Font", ["f1", 6]]]]],
      ["setCharSpacing", [-3]],
      ["showText", [glyphs("9")]],
    ]);
    // (0.556 * 6 - 3) / 6; with no font size the step would not be known.
    expect(painted[0]?.step).toBeCloseTo(0.056, 6);
  });
});

describe("walkPaint: a form XObject carries its own matrix", () => {
  it("applies the matrix of a form to the text in it, and the matrix of the page again after it", async () => {
    const painted = await paintedBy(() => [
      ["transform", [0.05, 0, 0, 1, 0, 0]],
      [
        "paintFormXObjectBegin",
        [
          [20, 0, 0, 1, 0, 0],
          [0, 0, 100, 100],
        ],
      ],
      ["beginText", null],
      font,
      ["showText", [glyphs("9")]],
      ["endText", null],
      ["paintFormXObjectEnd", null],
      ["beginText", null],
      ["showText", [glyphs("9")]],
    ]);
    // The form undoes the squeeze inside it. Outside it the squeeze is back.
    expect(painted[0]?.stretch).toBeCloseTo(1, 8);
    expect(painted[1]?.stretch).toBeCloseTo(20, 8);
  });

  it("reads a form with no matrix as the page matrix", async () => {
    const painted = await paintedBy(() => [
      ["transform", [0.05, 0, 0, 1, 0, 0]],
      ["paintFormXObjectBegin", [null, [0, 0, 100, 100]]],
      ["beginText", null],
      font,
      ["showText", [glyphs("9")]],
    ]);
    expect(painted[0]?.stretch).toBeCloseTo(20, 8);
  });
});

describe("walkPaint: a thin letter has no step of its own to judge", () => {
  it("gives a thin letter no step under honest tight spacing, and a wide one its step", async () => {
    const painted = await paintedBy(() => [
      ["beginText", null],
      font,
      ["setCharSpacing", [-2]],
      ["showText", [glyphs("l9")]],
    ]);
    expect(painted.map((p) => p.ch)).toEqual(["l", "9"]);
    // (0.222 * 12 - 2) / 12 is 0.055 and would pass for squeezed; it is plain tight spacing.
    expect(painted[0]?.step).toBeNull();
    expect(painted[1]?.step).toBeCloseTo(0.3893333, 6);
  });

  it("judges a glyph of 0.3 of a font size, and not one a little under it", async () => {
    const wide = (width: number): Glyph[] => [{ unicode: "9", width }];
    const at = async (width: number) =>
      (
        await paintedBy(() => [
          ["beginText", null],
          font,
          ["setCharSpacing", [-3]],
          ["showText", [wide(width)]],
        ])
      )[0]?.step;
    expect(await at(299)).toBeNull();
    expect(await at(300)).toBeCloseTo(0.05, 8);
  });
});

describe("walkPaint: a glyph thinner than any letter keeps its step", () => {
  const stepOf = async (width: number, spacing: number) =>
    (
      await paintedBy(() => [
        ["beginText", null],
        font,
        ["setCharSpacing", [spacing]],
        ["showText", [[{ unicode: "A", width }]]],
      ])
    )[0]?.step;

  it("gives a glyph of width 50 at no character spacing its own step, and a thin letter at Tc -2 none", async () => {
    expect(await stepOf(50, 0)).toBeCloseTo(0.05, 8);
    expect(await stepOf(222, -2)).toBeNull();
  });

  it("spares a glyph of 0.15 of a font size, and not one a little under it", async () => {
    expect(await stepOf(149, -2)).toBeCloseTo((0.149 * 12 - 2) / 12, 8);
    expect(await stepOf(150, -2)).toBeNull();
  });
});
