import { describe, expect, it } from "vitest";
import { GridIndexer, gridPlaceOf, type RawGridPage } from "./grid-layer.js";

const page: RawGridPage = {
  pageNo: 1,
  rows: 3,
  columns: 4,
  cells: [
    { row: 0, col: 0, text: "Part", hidden: false },
    { row: 0, col: 3, text: "Qty", hidden: false },
    { row: 2, col: 1, text: "SYN-1", hidden: true },
  ],
};

describe("GridIndexer", () => {
  const [indexed] = new GridIndexer().index([page]);

  it("makes each sheet a page whose size is its extent in columns and rows", () => {
    expect(indexed).toMatchObject({
      pageNo: 1,
      widthPt: 4,
      heightPt: 3,
      rotation: 0,
      characters: 4 + 3 + 5,
    });
  });

  it("makes each cell a segment with a row, a box in fractions of the sheet and its text", () => {
    expect(indexed?.segments.map((s) => [s.id, s.row, s.text])).toEqual([
      ["s1", 0, "Part"],
      ["s2", 0, "Qty"],
      ["s3", 2, "SYN-1"],
    ]);
    expect(indexed?.segments[1]?.box).toEqual([0.75, 0, 0.25, 0.33333]);
  });

  it("flags a cell of a hidden sheet, row or column as hidden", () => {
    expect(indexed?.segments.map((s) => s.flags)).toEqual([
      [],
      [],
      [{ flag: "hidden", reason: "hidden_cell" }],
    ]);
  });

  it("numbers the segments across all sheets", () => {
    const second: RawGridPage = {
      ...page,
      pageNo: 2,
      cells: page.cells.slice(0, 1),
    };
    const pages = new GridIndexer().index([page, second]);
    expect(pages[1]?.segments[0]?.id).toBe("s4");
  });

  it("reads the column and row of a cell back from its box and its sheet's extent", () => {
    if (indexed === undefined) throw new Error("no page");
    for (const segment of indexed.segments) {
      const cell = page.cells.find((c) => c.text === segment.text);
      expect(gridPlaceOf(indexed, segment)).toEqual({
        sheet: 1,
        row: cell?.row,
        column: cell?.col,
      });
    }
  });
});
