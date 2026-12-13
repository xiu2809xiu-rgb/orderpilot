import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type Ops = Record<string, number>;
interface Glyph {
  unicode: string;
  width: number;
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
