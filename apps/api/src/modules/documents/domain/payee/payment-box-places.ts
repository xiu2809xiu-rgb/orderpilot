import {
  wordsOf,
  type RuleBoard,
  type RulePiece,
} from "../extraction/po-rule-pieces.js";
import { isCell } from "../grid-layer.js";
import type { Segment } from "../text-layer.js";
import type { PaymentBoxLabels } from "./payment-box-labels.js";
import { ACCOUNT_CURRENCIES } from "./payment-box-words.js";

/** Left edges no further apart than this, in percent of the page, are one column. */
export const SAME_COLUMN = 3;
/** So are a label and a value that stands in a little, or under its middle. */
const INDENT = 6;
const ROWS_BELOW = 2;
/** The line under a value is one of the next few rows: another column may print its own in between. */
const ROWS_UNDER = 4;
/** What stands further to the right than this is most often in another block of the page. */
const SAME_BLOCK = 35;
/** So is what has more than this part of the page between itself and the piece before it. */
const BLOCK_GAP = 0.25;
/** A line with more space above it than this many of its own heights starts something else. */
const LINE_GAP = 1.2;
/** No payment box has more columns than this. */
const MOST_BESIDE = 12;

/** Some text and the piece it starts in. */
export interface Line {
  readonly text: string;
  readonly piece: RulePiece;
}

/** What stands to the right of a piece, up to the next label. */
export interface Beside {
  /** In the same block of the page. */
  readonly near: readonly RulePiece[];
  /** The first piece of the next block. */
  readonly across: RulePiece | null;
}

/** A colon or a currency in a column or a line of its own is not a value. */
export const saysNothing = (text: string): boolean =>
  wordsOf(text).every(({ w }) => ACCOUNT_CURRENCIES.has(w.toUpperCase()));

/** "Intermediary bank: N/A", "SWIFT: none": the paper says that there is none. */
const SAYS_NONE =
  /^[\s:]*(?:\p{Pd}+|n\.?\s?\/?\s?a|nil|none|not\s+\p{L}+)[\s.]*$/iu;
export const saysNone = (text: string): boolean => SAYS_NONE.test(text);

const middleOf = ({ box }: Segment): number => (box[0] + box[2] / 2) * 100;

/** Where a value stands when its label's own piece does not hold it, and where it may go on (ADR 0113). */
export class PaymentBoxPlaces {
  constructor(
    private readonly board: RuleBoard,
    private readonly labels: PaymentBoxLabels,
    private readonly segmentOf: (piece: RulePiece) => Segment | null,
  ) {}

  beside(piece: RulePiece): Beside {
    const near: RulePiece[] = [];
    const { row, at } = this.rowOf(piece);
    const right = row.slice(at + 1, at + 1 + MOST_BESIDE);
    let last = piece;
    let isAcross = false;
    for (const other of right) {
      if (this.labels.opens(other)) break;
      isAcross ||= this.isAcross(last, other);
      last = other;
      if (saysNothing(other.text)) continue;
      if (isAcross) return { near, across: other };
      near.push(other);
    }
    return { near, across: null };
  }

  /** The value in the column of a label, one or two rows down. Null when a label stands there. */
  below(label: RulePiece): RulePiece | null {
    for (let down = 1; down <= ROWS_BELOW; down += 1) {
      const [nearest] = this.board
        .piecesIn(label.page, label.row + down)
        .filter((piece) => this.isInColumn(label, piece))
        .sort((a, b) => Math.abs(a.x - label.x) - Math.abs(b.x - label.x));
      if (nearest === undefined) continue;
      if (this.labels.opens(nearest)) return null;
      if (!saysNothing(nearest.text)) return nearest;
      const [value] = this.beside(nearest).near;
      if (value !== undefined) return value;
    }
    return null;
  }

  /** What stands right before a piece in its row, and what stands above it in its column. */
  before(piece: RulePiece): RulePiece[] {
    const { row, at } = this.rowOf(piece);
    let above: RulePiece | undefined;
    for (let up = 1; up <= ROWS_BELOW && above === undefined; up += 1) {
      above = this.board
        .piecesIn(piece.page, piece.row - up)
        .find(({ x }) => Math.abs(x - piece.x) <= SAME_COLUMN);
    }
    return [row[at - 1], above].filter((other) => other !== undefined);
  }

  /**
   * The first line right under a value that says something: a second account, or
   * the rest of a long number. Null for a line with a label, its own or one
   * before it, and for one with a number before the value's column, because that
   * line is another value's.
   */
  under(label: RulePiece, value: RulePiece): Line | null {
    const from = Math.min(label.x, value.x) - SAME_COLUMN;
    const furthest = value.x + (value === label ? SAME_BLOCK : SAME_COLUMN);
    let above = value;
    for (let down = 1; down <= ROWS_UNDER; down += 1) {
      const pieces = this.board.piecesIn(value.page, value.row + down);
      const [any] = pieces;
      if (any === undefined) continue;
      if (!this.isRightUnder(above, any)) return null;
      const here = pieces.filter(
        ({ x }) => x >= from && x <= value.x + SAME_BLOCK,
      );
      const [first] = here;
      if (first === undefined) continue;
      if (first.x > furthest && !this.isInColumn(value, first)) continue;
      if (this.labels.opens(first) || this.isLabelled(first)) return null;
      const isBefore = (piece: RulePiece): boolean =>
        piece.x < value.x && !this.isInColumn(value, piece);
      if (here.some((one) => isBefore(one) && /[0-9]/.test(one.text))) {
        return null;
      }
      const labelled = here.findIndex((piece) => this.labels.opens(piece));
      const text = (labelled === -1 ? here : here.slice(0, labelled))
        .map((piece) => piece.text)
        .join(" ");
      if (!saysNothing(text)) return { text, piece: first };
      above = first;
    }
    return null;
  }

  /**
   * Whether a piece to the right of another one is in another block of the page.
   * The gap says so and not the distance of their left edges. The cells of a
   * sheet have no blocks: a merged one leaves empty ones before its neighbour.
   */
  private isAcross(left: RulePiece, right: RulePiece): boolean {
    const before = this.segmentOf(left);
    const after = this.segmentOf(right);
    if (before === null || after === null) return true;
    if (isCell(before) && isCell(after)) return false;
    return after.box[0] - (before.box[0] + before.box[2]) > BLOCK_GAP;
  }

  private isInColumn(label: RulePiece, value: RulePiece): boolean {
    const further = value.x - label.x;
    if (Math.abs(further) <= SAME_COLUMN) return true;
    const upper = this.segmentOf(label);
    const lower = this.segmentOf(value);
    if (upper === null || lower === null || isCell(lower)) return false;
    return (
      (further > 0 && further <= INDENT) ||
      Math.abs(middleOf(lower) - middleOf(upper)) <= INDENT
    );
  }

  /** The row of a piece and its place in it: `order` counts the pieces of a row without a gap. */
  private rowOf(piece: RulePiece): { row: readonly RulePiece[]; at: number } {
    const row = this.board.piecesIn(piece.page, piece.row);
    return { row, at: piece.order - (row[0]?.order ?? 0) };
  }

  /** Whether the piece before this one is a label that still wants its value. */
  private isLabelled(piece: RulePiece): boolean {
    const { row, at } = this.rowOf(piece);
    const before = row[at - 1];
    if (before === undefined || this.isAcross(before, piece)) return false;
    const [label] = this.labels.in(before);
    return label?.from === 0 && saysNothing(before.text.slice(label.to));
  }

  private isRightUnder(above: RulePiece, below: RulePiece): boolean {
    const upper = this.segmentOf(above);
    const lower = this.segmentOf(below);
    if (upper === null || lower === null) return false;
    const [, top, , height] = upper.box;
    return lower.box[1] - (top + height) <= LINE_GAP * height;
  }
}
