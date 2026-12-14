import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface Shape {
  seq: number;
  box: [number, number, number, number];
  fill: string | null;
  backing: boolean;
}
interface Ops {
  setFillRGBColor: number;
  setLineWidth: number;
  constructPath: number;
  transform: number;
  fillStroke: number;
  stroke: number;
}
type Walk = (
  list: { fnArray: number[]; argsArray: unknown[] },
  ops: Ops,
  isType3Font: (id: string) => boolean,
) => { shapes: Shape[]; shapesUsable: boolean };

const loadWalk = async (): Promise<{
  walk: Walk;
  ops: Ops;
}> => {
  const mod = (await import(
    pathToFileURL(resolve(import.meta.dirname, "pdf-page-paint.mjs")).href
  )) as { walkPaint: Walk };
  const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as {
    OPS: Ops;
  };
  return { walk: mod.walkPaint, ops: pdfjs.OPS };
};

/** moveTo, three lineTo and closePath around a rectangle, as pdf.js 6.5.438 writes it. */
const rectangleBuffer = (x0: number, y0: number, x1: number, y1: number) =>
  new Float32Array([0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1, 4]);

const centre = (box: Shape["box"]): [number, number] => [
  (box[0] + box[2]) / 2,
  (box[1] + box[3]) / 2,
];

const inside = (box: Shape["box"], [x, y]: [number, number]): boolean =>
  x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];

describe("walkPaint: the border of a stroked rectangle", () => {
  const bordered = async (
    paint: "fillStroke" | "stroke",
    before: (ops: Ops) => [number, unknown][] = () => [],
  ) => {
    const { walk, ops } = await loadWalk();
    const steps: [number, unknown][] = [
      [ops.setFillRGBColor, [13, 26, 76]],
      [ops.setLineWidth, [4]],
      ...before(ops),
      [
        ops.constructPath,
        [
          ops[paint],
          [rectangleBuffer(40, 690, 340, 720)],
          new Float32Array([40, 690, 340, 720]),
        ],
      ],
    ];
    return walk(
      {
        fnArray: steps.map(([op]) => op),
        argsArray: steps.map(([, args]) => args),
      },
      ops,
      () => false,
    );
  };

  it("covers four thin bands and leaves the inside to the fill", async () => {
    const { shapes } = await bordered("fillStroke");
    const covers = shapes.filter((shape) => !shape.backing);
    expect(shapes.filter((shape) => shape.backing)).toHaveLength(1);
    expect(covers).toHaveLength(4);
    // Half the line width (2) on each side of the path's own edge.
    expect(covers.map((shape) => shape.box)).toEqual([
      [38, 688, 342, 692],
      [38, 718, 342, 722],
      [38, 688, 42, 722],
      [338, 688, 342, 722],
    ]);
    expect(
      covers.some((shape) => inside(shape.box, centre([40, 690, 340, 720]))),
    ).toBe(false);
  });

  it("does the same for a stroke on its own, which comes after any fill", async () => {
    const { shapes } = await bordered("stroke");
    expect(shapes).toHaveLength(4);
    expect(shapes.every((shape) => !shape.backing)).toBe(true);
  });

  it("covers the whole box, grown by the line width, when the matrix turns the rectangle", async () => {
    const turn = Math.SQRT1_2;
    const { shapes } = await bordered("stroke", (ops) => [
      [ops.transform, [turn, turn, -turn, turn, 0, 0]],
    ]);
    expect(shapes).toHaveLength(1);
    const [, y0, , y1] = shapes[0]?.box ?? [0, 0, 0, 0];
    // A turned rectangle's box is taller than the 30 points the rectangle was.
    expect(y1 - y0).toBeGreaterThan(200);
  });
});
