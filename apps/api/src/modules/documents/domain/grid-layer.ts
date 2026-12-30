import type { IndexedPage, Segment } from "./text-layer.js";

/**
 * The cells of a spreadsheet or CSV as the sheet reader hands them over, and
 * as the indexer turns them into the text store's pages (ADR 0082). Plain data
 * only: it crosses a process boundary.
 */
export interface RawGridCell {
  /** From 0, counting from the top row of the sheet. */
  readonly row: number;
  /** From 0, counting from column A. */
  readonly col: number;
  readonly text: string;
  /** The cell lies in a hidden sheet, row or column. */
  readonly hidden: boolean;
}

export interface RawGridPage {
  /** The sheet's number, from 1, in the workbook's order. A CSV is sheet 1. */
  readonly pageNo: number;
  /** The extent of the sheet in cells: the last row and column that hold text, from 1. */
  readonly rows: number;
  readonly columns: number;
  readonly cells: readonly RawGridCell[];
}

const BOX_DECIMALS = 5;
/** Smaller than any text a person can see on a PDF page, which is flagged as hidden (`tiny_text`). */
const CELL_FONT_SIZE = 1;
const round = (n: number): number => {
  const scale = 10 ** BOX_DECIMALS;
  return Math.round(n * scale) / scale;
};

/**
 * Puts a sheet where the text store keeps a PDF page, so that the next steps
 * read both the same way:
 *
 * - the sheet is a page, and its extent in columns and rows is the page's
 *   width and height (`widthPt`, `heightPt`), with no rotation;
 * - a cell is a segment: `row` is its row, `box` is its place as fractions of
 *   the sheet's extent from the top left, as a PDF segment's box is of the
 *   page, so the cell's column is `box[0] * widthPt`;
 * - a cell has no font, so its `fontSize` is 1;
 * - a cell of a hidden sheet, row or column is flagged hidden, which caps any
 *   value cited from it as the flag does for hidden text in a PDF.
 */
export class GridIndexer {
  index(pages: readonly RawGridPage[]): IndexedPage[] {
    let next = 1;
    return pages.map((page) => {
      const segments: Segment[] = page.cells.map((cell) => {
        const segment: Segment = {
          id: `s${String(next)}`,
          row: cell.row,
          text: cell.text,
          box: [
            round(cell.col / page.columns),
            round(cell.row / page.rows),
            round(1 / page.columns),
            round(1 / page.rows),
          ],
          fontSize: CELL_FONT_SIZE,
          flags: cell.hidden ? [{ flag: "hidden", reason: "hidden_cell" }] : [],
        };
        next += 1;
        return segment;
      });
      return {
        pageNo: page.pageNo,
        widthPt: page.columns,
        heightPt: page.rows,
        rotation: 0,
        characters: segments.reduce((sum, s) => sum + s.text.length, 0),
        segments,
      };
    });
  }
}

/** Whether a segment is a cell of a sheet and not text printed on a page. */
export const isCell = ({ fontSize }: Pick<Segment, "fontSize">): boolean =>
  fontSize === CELL_FONT_SIZE;

/** Where a cell is: its sheet, row and column, all from the numbers the page keeps. */
export function gridPlaceOf(
  page: Pick<IndexedPage, "pageNo" | "widthPt">,
  segment: Pick<Segment, "row" | "box">,
): { sheet: number; row: number; column: number } {
  return {
    sheet: page.pageNo,
    row: segment.row,
    column: Math.round(segment.box[0] * page.widthPt),
  };
}
