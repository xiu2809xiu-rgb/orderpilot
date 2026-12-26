import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type Ops = Record<string, number>;
interface Glyph {
  unicode: string;
  width: number;
  isSpace?: boolean;
  vmetric?: number[];
}
interface Painted {
  ch: string;
  x: number | null;
  y: number | null;
  outside: boolean;
  annotation: boolean;
}
type Walk = (
  list: { fnArray: number[]; argsArray: unknown[] },
  ops: Ops,
  isType3Font: (id: string) => boolean,
  placing?: {
    view?: number[];
    fontMatrixOf?: (id: string) => number[] | null;
  },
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

/** A glyph for each character, 556 thousandths wide (6.672 points at 12), and a space 278. */
const glyphs = (text: string): Glyph[] =>
  Array.from(text, (unicode) =>
    unicode === " "
      ? { unicode, width: 278, isSpace: true }
      : { unicode, width: 556 },
  );

const WIDTH = 6.672;

const placedBy = async (
  steps: (ops: Ops) => [string, unknown][],
  placing: Parameters<Walk>[3] = {},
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
    placing,
  ).painted;
};

const spot = (p: Painted | undefined): [number, number] => [
  p?.x ?? Number.NaN,
  p?.y ?? Number.NaN,
];

const font: [string, unknown] = ["setFont", ["f1", 12]];

describe("walkPaint: where each glyph starts, as pdf.js places the text", () => {
  it("starts a text object at its line move and steps the pen by the glyph width", async () => {
    const painted = await placedBy(() => [
      ["beginText", null],
      font,
      ["moveText", [50, 700]],
      ["showText", [glyphs("99")]],
    ]);
    expect(spot(painted[0])[0]).toBeCloseTo(50, 6);
    expect(spot(painted[0])[1]).toBeCloseTo(700, 6);
    expect(spot(painted[1])[0]).toBeCloseTo(50 + WIDTH, 4);
  });

  it("adds character spacing after each glyph, word spacing after a space, and scales both by Tz", async () => {
    const painted = await placedBy(() => [
      ["beginText", null],
      font,
      ["setCharSpacing", [1]],
      ["setWordSpacing", [4]],
      ["setHScale", [50]],
      ["showText", [glyphs("9 9")]],
    ]);
    // 9 steps (6.672 + 1) * 0.5; the space steps (3.336 + 1 + 4) * 0.5.
    expect(painted.map((p) => p.ch)).toEqual(["9", "9"]);
    expect(spot(painted[0])[0]).toBeCloseTo(0, 6);
    expect(spot(painted[1])[0]).toBeCloseTo(
      (WIDTH + 1) * 0.5 + (0.278 * 12 + 1 + 4) * 0.5,
      4,
    );
  });

  it("follows TD, T*, a text matrix and a rise, in the space the current matrix gives", async () => {
    const painted = await placedBy(() => [
      ["transform", [2, 0, 0, 1, 10, 0]],
      ["beginText", null],
      font,
      ["setTextMatrix", [new Float32Array([1, 0, 0, 1, 20, 300])]],
      ["setLeadingMoveText", [5, -14]],
      ["showText", [glyphs("9")]],
      ["nextLine", null],
      ["setTextRise", [3]],
      ["showText", [glyphs("9")]],
    ]);
    // (20 + 5) * 2 + 10 across, 300 - 14 up; then one more line of 14, and a rise of 3.
    expect(spot(painted[0])[0]).toBeCloseTo(60, 4);
    expect(spot(painted[0])[1]).toBeCloseTo(286, 4);
    expect(spot(painted[1])[0]).toBeCloseTo(60, 4);
    expect(spot(painted[1])[1]).toBeCloseTo(272 + 3, 4);
  });

  it("moves the pen for a TJ number, and a number after no glyph adds the character spacing too", async () => {
    const painted = await placedBy(() => [
      ["beginText", null],
      font,
      ["setCharSpacing", [1]],
      [
        "showText",
        [[...glyphs("9"), -500, ...glyphs("9"), -100, -100, ...glyphs("9")]],
      ],
    ]);
    // The first number (-500 at 12 points: +6) goes after the glyph with its
    // character spacing; the second of two in a row adds the spacing as well.
    expect(spot(painted[1])[0]).toBeCloseTo(WIDTH + 1 + 6, 4);
    expect(spot(painted[2])[0]).toBeCloseTo(
      WIDTH + 1 + 6 + (WIDTH + 1) + 1.2 + (1 + 1.2),
      4,
    );
  });

  it("brings the pen back at a restore", async () => {
    const painted = await placedBy(() => [
      ["beginText", null],
      font,
      ["moveText", [50, 700]],
      ["save", null],
      ["showText", [glyphs("99")]],
      ["restore", null],
      ["showText", [glyphs("9")]],
    ]);
    expect(spot(painted[2])[0]).toBeCloseTo(50, 6);
  });

  it("places a glyph inside a form by the matrix of the form", async () => {
    const painted = await placedBy(() => [
      ["transform", [0.5, 0, 0, 0.5, 0, 0]],
      [
        "paintFormXObjectBegin",
        [
          [1, 0, 0, 1, 100, 200],
          [0, 0, 500, 500],
        ],
      ],
      ["beginText", null],
      font,
      ["moveText", [10, 20]],
      ["showText", [glyphs("9")]],
    ]);
    expect(spot(painted[0])).toEqual([55, 110]);
  });
});

describe("walkPaint: glyphs that pdf.js leaves out of the text", () => {
  const view = [0, 0, 400, 842];

  it("marks a glyph that starts outside the crop box, and still reports where", async () => {
    const painted = await placedBy(
      () => [
        ["beginText", null],
        font,
        ["moveText", [500, 700]],
        ["showText", [glyphs("99")]],
      ],
      { view },
    );
    expect(painted.map((p) => p.outside)).toEqual([true, true]);
    expect(spot(painted[0])[0]).toBeCloseTo(500, 6);
  });

  it("moves the pen by the width alone past a dropped glyph, so that the first glyph back inside is where pdf.js puts it", async () => {
    const painted = await placedBy(
      () => [
        ["beginText", null],
        font,
        ["setCharSpacing", [100]],
        ["moveText", [-20, 700]],
        ["showText", [glyphs("9999")]],
      ],
      { view },
    );
    // -20 and -13.328 start outside and end before 0; -6.656 ends at 0.016 and
    // is kept. The pen reached it by width alone, though Tc is 100, and the
    // kept glyph then adds Tc.
    expect(painted.map((p) => p.outside)).toEqual([true, true, false, false]);
    expect(spot(painted[2])[0]).toBeCloseTo(-20 + 2 * WIDTH, 4);
    expect(spot(painted[3])[0]).toBeCloseTo(-20 + 3 * WIDTH + 100, 4);
  });

  it("does not move the pen for a TJ number after a dropped glyph", async () => {
    const painted = await placedBy(
      () => [
        ["beginText", null],
        font,
        ["moveText", [-20, 700]],
        ["showText", [[...glyphs("9"), -1000, ...glyphs("9")]]],
      ],
      { view },
    );
    expect(spot(painted[1])[0]).toBeCloseTo(-20 + WIDTH, 4);
  });

  it("keeps a combining mark that starts outside, as pdf.js does", async () => {
    const painted = await placedBy(
      () => [
        ["beginText", null],
        font,
        ["moveText", [500, 700]],
        ["showText", [[{ unicode: "\u0301", width: 0 }]]],
      ],
      { view },
    );
    expect(painted[0]?.outside).toBe(false);
  });

  it("marks glyphs painted inside an annotation, which are never text items", async () => {
    const painted = await placedBy(() => [
      ["beginAnnotation", ["a1", [0, 0, 100, 100]]],
      ["beginText", null],
      font,
      ["showText", [glyphs("9")]],
      ["endAnnotation", null],
      ["beginText", null],
      ["showText", [glyphs("9")]],
    ]);
    expect(painted.map((p) => p.annotation)).toEqual([true, false]);
    expect(painted[0]?.x).toBeNull();
  });
});

describe("walkPaint: a glyph it cannot place has no place", () => {
  it("gives a vertical glyph none, and the pen stays unknown until the next line move", async () => {
    const vertical: Glyph = { unicode: "9", width: 556, vmetric: [1, 2, 3] };
    const painted = await placedBy(() => [
      ["beginText", null],
      font,
      ["moveText", [50, 700]],
      ["showText", [[vertical, ...glyphs("9")]]],
      ["moveText", [0, -14]],
      ["showText", [glyphs("9")]],
    ]);
    expect(painted[0]?.x).toBeNull();
    expect(painted[1]?.x).toBeNull();
    expect(spot(painted[2])).toEqual([50, 686]);
  });

  it("gives a glyph of a negative font size, an unreadable matrix or an unknown Type 3 font none", async () => {
    const negative = await placedBy(() => [
      ["beginText", null],
      ["setFont", ["f1", -12]],
      ["showText", [glyphs("9")]],
    ]);
    expect(negative[0]?.x).toBeNull();
    const broken = await placedBy(() => [
      ["beginText", null],
      font,
      ["setTextMatrix", [[1, 2, 3]]],
      ["showText", [glyphs("9")]],
    ]);
    expect(broken[0]?.x).toBeNull();
    const procedure = await placedBy(
      () => [["beginText", null], font, ["showText", [glyphs("9")]]],
      {},
      true,
    );
    expect(procedure[0]?.x).toBeNull();
  });

  it("places a Type 3 glyph by the matrix of its font", async () => {
    const painted = await placedBy(
      () => [["beginText", null], font, ["showText", [glyphs("99")]]],
      { fontMatrixOf: () => [0.002, 0, 0, 0.002, 0, 0] },
      true,
    );
    expect(spot(painted[1])[0]).toBeCloseTo(556 * 0.002 * 12, 6);
  });
});
