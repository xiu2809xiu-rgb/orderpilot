import { MAX_PAGE_BACKGROUND_WORK } from "./background-behind.js";
import { hiddenReasonsOf, visibleCharactersOf } from "./hidden-text.js";
import type {
  Box,
  IndexedPage,
  Matrix,
  RawPage,
  RawTextItem,
  Segment,
  SegmentFlag,
} from "./text-layer.js";

/** Items whose baselines differ by less than this share of the font size are on one row. */
const SAME_BASELINE = 0.3;

/** A gap wider than this many font sizes starts a new segment: a new column or cell. */
const COLUMN_GAP = 1.5;

/** A gap wider than this share of the font size is a space, when the text has none there. */
const SPACE_GAP = 0.12;

/** Text running more than this share off the horizontal (about 2 degrees) is called rotated. */
const HORIZONTAL_SLOPE = 0.035;

/**
 * An item that starts inside the one to its left by more than this share of the
 * narrower of the two lies on it. Honest text hardly ever does (kerning moves
 * a letter by a few percent of its width; a fake bold or a cell that overflows
 * can, and is marked, see ADR 0076), so it is not a tolerance to tune.
 */
const OVERLAP_SHARE = 0.5;

const BOX_DECIMALS = 5;

/** An item placed on the page: its box in points from the top left, and how it was painted. */
interface Placed {
  readonly text: string;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly baseline: number;
  readonly fontSize: number;
  readonly flags: readonly SegmentFlag[];
  readonly horizontal: boolean;
  /** Some character of it can be seen, so that it can lie on another item. */
  readonly visible: boolean;
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

const round = (n: number): number => {
  const scale = 10 ** BOX_DECIMALS;
  return Math.round(n * scale) / scale;
};

/**
 * Where an item lies on the page at scale 1. The box is the axis-aligned
 * rectangle around the item's em box (from the font's descent to its ascent),
 * mapped through the page's own transform, so a /Rotate page and rotated text
 * get a right box. Words inside an item have no box of their own: pdf.js gives
 * none.
 */
function place(
  item: RawTextItem,
  page: RawPage,
  work: { left: number },
): Placed | null {
  if (item.text.trim() === "") return null;
  const [a, b, c, d, e, f] = item.transform;
  const along = Math.hypot(a, b);
  const up = Math.hypot(c, d);
  const fontSize = up > 0 ? up : along;
  if (!(fontSize > 0) || !Number.isFinite(item.width)) return null;
  const ux = along > 0 ? a / along : 1;
  const uy = along > 0 ? b / along : 0;
  const vx = up > 0 ? c / up : 0;
  const vy = up > 0 ? d / up : 1;

  const xs: number[] = [];
  const ys: number[] = [];
  const userXs: number[] = [];
  const userYs: number[] = [];
  for (const s of [0, item.width]) {
    for (const t of [item.descent * fontSize, item.ascent * fontSize]) {
      const ux2 = e + s * ux + t * vx;
      const uy2 = f + s * uy + t * vy;
      const [x, y] = apply(page.viewTransform, ux2, uy2);
      xs.push(x);
      ys.push(y);
      userXs.push(ux2);
      userYs.push(uy2);
    }
  }
  const [, baseline] = apply(page.viewTransform, e, f);
  const [ax, ay] = apply(
    [
      page.viewTransform[0],
      page.viewTransform[1],
      page.viewTransform[2],
      page.viewTransform[3],
      0,
      0,
    ],
    ux,
    uy,
  );
  const horizontal =
    ax > 0 && Math.abs(ay) <= HORIZONTAL_SLOPE * Math.hypot(ax, ay);

  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const box: Box = [
    x0 / page.width,
    y0 / page.height,
    (x1 - x0) / page.width,
    (y1 - y0) / page.height,
  ];
  // The same corners before the viewport turns them into fractions: the
  // shapes the reader found are in this space, so the two compare directly.
  const backdrop =
    item.firstSeq === null || item.lastSeq === null
      ? undefined
      : {
          box: [
            Math.min(...userXs),
            Math.min(...userYs),
            Math.max(...userXs),
            Math.max(...userYs),
          ] as const,
          firstSeq: item.firstSeq,
          lastSeq: item.lastSeq,
          shapes: page.shapes,
          work,
        };
  const flags: SegmentFlag[] = hiddenReasonsOf({
    fontSize,
    horizontalScale: along,
    verticalScale: up,
    advance: item.width,
    visibleCharacters: visibleCharactersOf(item.text),
    glyphStretch: item.glyphStretch,
    glyphStep: item.glyphStep,
    fills: item.fills,
    invisible: item.invisible,
    unmatched: item.unmatched,
    box,
    backdrop,
  }).map((reason) => ({ flag: "hidden", reason }));
  if (!horizontal) flags.push({ flag: "rotated" });
  return {
    text: item.text,
    x0,
    x1,
    y0,
    y1,
    baseline,
    fontSize,
    flags,
    horizontal,
    visible: visibleCharactersOf(item.text) > 0,
  };
}

const SQUEEZED: SegmentFlag = { flag: "hidden", reason: "squeezed_text" };

/**
 * Marks every item of a row that lies on another one. With strongly negative
 * character spacing pdf.js gives one item for each glyph, each of its normal
 * width and each starting a little after the one before, so no item alone looks
 * squeezed: only their positions in the row do. This runs on the whole row,
 * before `cut` joins neighbours into segments, because after the cut the run
 * would already be one segment with the plain text beside it. Both items of a
 * pair are marked: the later one is on the earlier one, and the earlier one is
 * under it.
 */
function markOverlaps(row: readonly Placed[]): Placed[] {
  const marked = new Set<Placed>();
  // The item reaching furthest right so far, not just the one before: a wide
  // piece can lie under several small ones that are each clear of the last.
  let reach: Placed | undefined;
  for (const item of row) {
    if (!item.visible) continue;
    if (reach !== undefined) {
      const overlap = reach.x1 - item.x0;
      const narrower = Math.min(reach.x1 - reach.x0, item.x1 - item.x0);
      if (narrower > 0 && overlap > OVERLAP_SHARE * narrower) {
        marked.add(reach);
        marked.add(item);
      }
    }
    if (reach === undefined || item.x1 > reach.x1) reach = item;
  }
  return row.map((item) =>
    marked.has(item) &&
    !item.flags.some((f) => f.flag === "hidden" && f.reason === "squeezed_text")
      ? { ...item, flags: [...item.flags, SQUEEZED] }
      : item,
  );
}

/** Flags as one comparable string: items that differ in it are never merged. */
const flagKey = (flags: readonly SegmentFlag[]): string =>
  flags
    .map((f) => (f.flag === "hidden" ? `hidden:${f.reason}` : f.flag))
    .sort()
    .join(",");

/** Items of one row, left to right, cut into segments at each wide gap. */
function cut(row: readonly Placed[]): Placed[][] {
  const cells: Placed[][] = [];
  let current: Placed[] = [];
  for (const item of row) {
    const last = current[current.length - 1];
    if (last === undefined) {
      current = [item];
      continue;
    }
    const gap = item.x0 - last.x1;
    const limit = COLUMN_GAP * Math.max(last.fontSize, item.fontSize);
    if (gap > limit || flagKey(last.flags) !== flagKey(item.flags)) {
      cells.push(current);
      current = [item];
    } else {
      current.push(item);
    }
  }
  if (current.length > 0) cells.push(current);
  return cells;
}

function textOf(cell: readonly Placed[]): string {
  let text = "";
  let previous: Placed | undefined;
  for (const item of cell) {
    if (previous !== undefined) {
      const gap = item.x0 - previous.x1;
      const spaced = /\s$/.test(text) || /^\s/.test(item.text);
      if (
        !spaced &&
        gap > SPACE_GAP * Math.max(previous.fontSize, item.fontSize)
      ) {
        text += " ";
      }
    }
    text += item.text;
    previous = item;
  }
  return text.trim();
}

/**
 * Cuts a PDF's text items into rows and segments, with a box for each.
 *
 * Items on one baseline form a row, left to right. A gap wider than 1.5 times
 * the font size starts a new segment, so a table's cells stay apart and a
 * sentence stays whole. Ids run s1, s2, ... through the whole document, in
 * reading order: page, row from the top, then left to right.
 *
 * Text that is not horizontal is not merged into rows: each such item is its
 * own segment, marked `rotated`, after the rows of its page. Its box is right,
 * its reading order is not tried. Items painted in a way a person cannot see
 * are marked `hidden` with the reason, and are never merged with visible ones.
 */
export class TextLayerIndexer {
  index(pages: readonly RawPage[]): IndexedPage[] {
    let next = 1;
    return pages.map((page) => {
      // One allowance for the whole page, so that thousands of items each just
      // under the limit of one still cost a bounded time together.
      const work = { left: MAX_PAGE_BACKGROUND_WORK };
      const placed = page.items
        .map((item) => place(item, page, work))
        .filter((item): item is Placed => item !== null);
      const rows = this.rowsOf(placed.filter((p) => p.horizontal));
      const segments: Segment[] = [];
      const toSegment = (cell: readonly Placed[], row: number): Segment => {
        const x0 = Math.min(...cell.map((p) => p.x0));
        const x1 = Math.max(...cell.map((p) => p.x1));
        const y0 = Math.min(...cell.map((p) => p.y0));
        const y1 = Math.max(...cell.map((p) => p.y1));
        const first = cell[0];
        return {
          id: `s${String(next++)}`,
          row,
          text: textOf(cell),
          box: [
            round(x0 / page.width),
            round(y0 / page.height),
            round((x1 - x0) / page.width),
            round((y1 - y0) / page.height),
          ],
          fontSize: round(Math.max(...cell.map((p) => p.fontSize))),
          flags: first?.flags ?? [],
        };
      };
      rows.forEach((row, rowNo) => {
        for (const cell of cut(row)) segments.push(toSegment(cell, rowNo));
      });
      const rotated = placed
        .filter((p) => !p.horizontal)
        .sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0);
      rotated.forEach((item, at) => {
        segments.push(toSegment([item], rows.length + at));
      });
      return {
        pageNo: page.pageNo,
        widthPt: round(page.width),
        heightPt: round(page.height),
        rotation: page.rotation,
        characters: segments.reduce((sum, s) => sum + s.text.length, 0),
        segments,
      };
    });
  }

  /** Horizontal items grouped by baseline, top to bottom, each row left to right. */
  private rowsOf(items: readonly Placed[]): Placed[][] {
    const sorted = [...items].sort(
      (p, q) => p.baseline - q.baseline || p.x0 - q.x0,
    );
    const rows: Placed[][] = [];
    let reference = Number.NEGATIVE_INFINITY;
    for (const item of sorted) {
      const row = rows[rows.length - 1];
      if (
        row !== undefined &&
        Math.abs(item.baseline - reference) <= SAME_BASELINE * item.fontSize
      ) {
        row.push(item);
      } else {
        rows.push([item]);
        reference = item.baseline;
      }
    }
    return rows.map((row) => markOverlaps(row.sort((p, q) => p.x0 - q.x0)));
  }
}
