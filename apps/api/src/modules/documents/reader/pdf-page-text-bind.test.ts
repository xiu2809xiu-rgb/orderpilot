import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

interface Item {
  str: string;
  dir: string;
  transform: number[];
  width: number;
}
interface Painted {
  ch: string;
  stretch: number | null;
  step: number | null;
  fill: string | null;
  invisible: boolean;
  seq: number;
  x: number | null;
  y: number | null;
  outside: boolean;
  annotation: boolean;
}
interface Facts {
  fill: string | null;
  fills: string[];
  unmatched: boolean;
  glyphStretch: number;
}
type Bind = (items: Item[], painted: Painted[]) => Facts[];

const load = async (): Promise<Bind> => {
  const mod = (await import(
    pathToFileURL(resolve(import.meta.dirname, "pdf-page-text.mjs")).href
  )) as { paintOfItems: Bind };
  return mod.paintOfItems;
};

const BLACK = "#000000";
const WHITE = "#ffffff";

/** An item of 12 points that starts at (x, y) and runs `width` along the line. */
const item = (str: string, x: number, y: number, width = 40): Item => ({
  str,
  dir: "ltr",
  transform: [12, 0, 0, 12, x, y],
  width,
});

/** The glyphs of `text`, painted from (x, y), 6 points apart, in one fill. */
const run = (
  text: string,
  x: number,
  y: number,
  fill: string,
  seq: number,
  over: Partial<Painted> = {},
): Painted[] =>
  Array.from(text, (ch, i) => ({
    ch,
    stretch: 1,
    step: 0.5,
    fill,
    invisible: false,
    seq,
    x: x + 6 * i,
    y,
    outside: false,
    annotation: false,
    ...over,
  }));

describe("paintOfItems: an item takes its facts from the glyphs painted where it lies", () => {
  it("ignores a plain copy of its characters that lies elsewhere, though it is painted first", async () => {
    const bind = await load();
    const [facts] = bind(
      [item("SECRET", 50, 600)],
      [
        ...run("SECRET", 500, 600, BLACK, 1),
        ...run("SECRET", 50, 600, WHITE, 2),
      ],
    );
    expect(facts?.fills).toEqual([WHITE]);
  });

  it("gives each of two items its own facts when both lie inside the page", async () => {
    const bind = await load();
    const facts = bind(
      [item("SECRET", 300, 500), item("SECRET", 50, 600)],
      [
        ...run("SECRET", 300, 500, BLACK, 1),
        ...run("SECRET", 50, 600, WHITE, 2),
      ],
    );
    expect(facts.map((f) => f.fills)).toEqual([[BLACK], [WHITE]]);
  });

  it("leaves out a glyph that pdf.js drops and one painted inside an annotation, even where they lie on the item", async () => {
    const bind = await load();
    const [facts] = bind(
      [item("SECRET", 50, 600)],
      [
        ...run("SECRET", 50, 600, BLACK, 1, { outside: true }),
        ...run("SECRET", 50, 600, BLACK, 2, { annotation: true }),
        ...run("SECRET", 50, 600, WHITE, 3),
      ],
    );
    expect(facts?.fills).toEqual([WHITE]);
  });

  it("calls an item unmatched when no run of its characters lies where it does", async () => {
    const bind = await load();
    const [facts] = bind(
      [item("SECRET", 50, 600)],
      run("SECRET", 50, 400, BLACK, 1),
    );
    expect(facts?.unmatched).toBe(true);
  });

  it("still finds the characters of a glyph that has no place, in painting order, as before", async () => {
    const bind = await load();
    const [facts] = bind(
      [item("SECRET", 50, 600)],
      run("SECRET", 0, 0, WHITE, 1, { x: null, y: null }),
    );
    expect(facts?.unmatched).toBe(false);
    expect(facts?.fills).toEqual([WHITE]);
  });

  it("counts a glyph that lies on the item, has one of its characters and was taken by no item, on the strict side", async () => {
    const bind = await load();
    // A white A drawn over the first letter that no item holds: pdf.js made
    // one item of the black word, and nothing says the white glyph is not in it.
    const [facts] = bind(
      [item("AB", 50, 600, 12)],
      [...run("AB", 50, 600, BLACK, 1), ...run("A", 50, 600, WHITE, 2)],
    );
    expect(facts?.fills).toEqual([BLACK, WHITE]);
    expect(facts?.fill).toBeNull();
  });

  it("does not count such a glyph when another item holds it", async () => {
    const bind = await load();
    const facts = bind(
      [item("AB", 50, 600, 12), item("A", 50, 600, 6)],
      [...run("AB", 50, 600, BLACK, 1), ...run("A", 50, 600, WHITE, 2)],
    );
    expect(facts.map((f) => f.fills)).toEqual([[BLACK], [WHITE]]);
  });

  it("reads an item in a turned line by its own direction", async () => {
    const bind = await load();
    const turned: Item = {
      str: "SECRET",
      dir: "ltr",
      transform: [0, 12, -12, 0, 100, 100],
      width: 40,
    };
    const along = run("SECRET", 0, 0, WHITE, 2).map((p, i) => ({
      ...p,
      x: 100,
      y: 100 + 6 * i,
    }));
    const [facts] = bind(
      [turned],
      [...run("SECRET", 112, 100, BLACK, 1), ...along],
    );
    expect(facts?.fills).toEqual([WHITE]);
  });

  it("reads an item whose span is too large for the grid by looking at every placed glyph, with the same result", async () => {
    const bind = await load();
    const diagonal = Math.SQRT1_2;
    const long: Item = {
      str: "SECRET",
      dir: "ltr",
      transform: [
        12 * diagonal,
        12 * diagonal,
        -12 * diagonal,
        12 * diagonal,
        0,
        0,
      ],
      width: 9000,
    };
    const onLine = (fill: string, seq: number) =>
      run("SECRET", 0, 0, fill, seq).map((p, i) => ({
        ...p,
        x: 6 * i * diagonal,
        y: 6 * i * diagonal,
      }));
    const [facts] = bind(
      [long],
      [...run("SECRET", 900, 0, BLACK, 1), ...onLine(WHITE, 2)],
    );
    expect(facts?.fills).toEqual([WHITE]);
  });

  it("prefers the glyphs that lie on the item to a glyph with no place, which is painted first", async () => {
    const bind = await load();
    const [facts] = bind(
      [item("SECRET", 50, 600)],
      [
        ...run("SECRET", 0, 0, BLACK, 1, { x: null, y: null }),
        ...run("SECRET", 50, 600, WHITE, 2),
      ],
    );
    expect(facts?.fills).toEqual([WHITE]);
  });
});

describe("paintOfItems: glyphs with no place", () => {
  const loose = { x: null, y: null } as const;

  it("counts a white copy of an item's characters that has no place and that no item took, though a plain loose copy is painted first", async () => {
    const bind = await load();
    const [facts] = bind(
      [item("SECRET", 50, 600)],
      [
        ...run("SECRET", 0, 0, BLACK, 1, loose),
        ...run("SECRET", 0, 0, WHITE, 2, loose),
      ],
    );
    expect(facts?.fills).toEqual([BLACK, WHITE]);
    expect(facts?.fill).toBeNull();
  });

  it("gives two items with the same characters every unplaced copy of them, whichever item took it", async () => {
    const bind = await load();
    const facts = bind(
      [item("SECRET", 50, 600), item("SECRET", 50, 500)],
      [
        ...run("SECRET", 0, 0, BLACK, 1, loose),
        ...run("SECRET", 0, 0, WHITE, 2, loose),
      ],
    );
    expect(facts.map((f) => f.fills)).toEqual([
      [BLACK, WHITE],
      [WHITE, BLACK],
    ]);
  });

  it("flags a white item whose own copy a second item took, after a plain decoy took its place", async () => {
    // Bound by painting order, the decoy goes to the white item, the white copy
    // to the plain item, and the plain item's own copy is left over: the white
    // item would read plain.
    const bind = await load();
    const [white] = bind(
      [item("SECRET", 50, 600), item("SECRET", 50, 500)],
      [
        ...run("SECRET", 0, 0, BLACK, 1, loose),
        ...run("SECRET", 0, 0, WHITE, 2, loose),
        ...run("SECRET", 0, 0, BLACK, 3, loose),
      ],
    );
    expect(white?.fills).toContain(WHITE);
    expect(white?.fill).toBeNull();
  });

  it("looks only at the unplaced copies of an item's own characters, so other unplaced glyphs cost it nothing", async () => {
    // A thousand items "a", each matched by one unplaced "a", and fifty
    // thousand unplaced "b" after them. Each item visits the thousand "a"
    // glyphs, a million steps in all, inside the page's budget; a walk over
    // every unplaced glyph would spend fifty times that and leave the later
    // items unmatched.
    const bind = await load();
    const items = Array.from({ length: 1_000 }, (_, i) =>
      item("a", 50, 700 - i * 0.5, 6),
    );
    const painted = [
      ...Array.from({ length: 1_000 }, (_, i) =>
        run("a", 0, 0, BLACK, i, loose),
      ).flat(),
      ...Array.from({ length: 50_000 }, (_, i) =>
        run("b", 0, 0, WHITE, 1_000 + i, loose),
      ).flat(),
    ];
    const facts = bind(items, painted);
    expect(facts.filter((f) => f.unmatched)).toHaveLength(0);
    expect(facts.at(-1)?.fills).toEqual([BLACK]);
  });

  it("stops at the page's step budget when many items share many unplaced copies, and leaves the rest unmatched", async () => {
    // Five thousand items "a" and a hundred thousand unplaced "a": each item
    // would visit every copy. The budget ends the pass early instead of after
    // half a billion steps, and the items past it say they were not matched.
    const bind = await load();
    const items = Array.from({ length: 5_000 }, (_, i) =>
      item("a", 50, 700 - i * 0.1, 6),
    );
    const painted = Array.from({ length: 100_000 }, (_, i) =>
      run("a", 0, 0, BLACK, i, loose),
    ).flat();
    const started = performance.now();
    const facts = bind(items, painted);
    expect(performance.now() - started).toBeLessThan(10_000);
    expect(facts.at(-1)?.unmatched).toBe(true);
  }, 120_000);
});
