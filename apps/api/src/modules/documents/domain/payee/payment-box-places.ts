import {
  wordsOf,
  type RuleBoard,
  type RulePiece,
} from "../extraction/po-rule-pieces.js";
import type { Box } from "../text-layer.js";
import type { PaymentBoxLabels } from "./payment-box-labels.js";
import { ACCOUNT_CURRENCIES } from "./payment-box-words.js";

/** One column of a printed box, in percent of the page, and how far down its value may stand. */
export const SAME_COLUMN = 3;
const ROWS_BELOW = 2;
/** The line under a value is one of the next few rows: another column may print its own in between. */
const ROWS_UNDER = 4;
/** What stands further to the right than this is most often in another block of the page. */
const SAME_BLOCK = 35;
/** So is what has more than this part of the page between itself and the piece before it. */
const BLOCK_GAP = 0.25;
/** A line with more space above it than this many of its own heights starts something else. */
const LINE_GAP = 1.2;

/** A colon or a currency in a column or a line of its own is not a value. */
function saysNothing(text: string): boolean {
  const words = wordsOf(text);
  const [only] = words;
  return (
    only === undefined ||
    (words.length === 1 && ACCOUNT_CURRENCIES.has(only.w.toUpperCase()))
  );
}

/** Where a value stands when its label's own piece does not hold it, and where it may go on (ADR 0113). */
export class PaymentBoxPlaces {
  constructor(
    private readonly board: RuleBoard,
    private readonly labels: PaymentBoxLabels,
    private readonly boxOf: (piece: RulePiece) => Box | null,
  ) {}

  /**
   * Whether a piece to the right of another one is in another block of the page.
   * The gap says so and not the distance of their left edges: the cells of a
   * sheet touch, however wide they are.
   */
  isAcross(left: RulePiece, right: RulePiece): boolean {
    if (left.row !== right.row) return false;
    const before = this.boxOf(left);
    const after = this.boxOf(right);
    if (before === null || after === null) return true;
    return after[0] - (before[0] + before[2]) > BLOCK_GAP;
  }

  /** To the right of a label, then below it. A piece that starts with a label is another value's. */
  beside(label: RulePiece): RulePiece[] {
    let right = this.board.rightOf(label);
    while (right !== null && saysNothing(right.text)) {
      right = this.board.rightOf(right);
    }
    const below = this.board.below(label, SAME_COLUMN, ROWS_BELOW)?.piece;
    return [right, below ?? null].filter(
      (one): one is RulePiece => one !== null && !this.labels.opens(one),
    );
  }

  /**
   * The first line right under a value that says something: a second account, or
   * the rest of a long number. Null for a line with a label, its own or one
   * before it, because that line is another value's.
   */
  under(label: RulePiece, value: RulePiece): string | null {
    const furthest = value.x + (value === label ? SAME_BLOCK : SAME_COLUMN);
    let above = value;
    for (const row of this.board.rowsOf(value.page)) {
      if (row <= value.row) continue;
      if (row - value.row > ROWS_UNDER) return null;
      const pieces = this.board.piecesIn(value.page, row);
      const [any] = pieces;
      if (any === undefined || !this.isRightUnder(above, any)) return null;
      const here = pieces.filter(
        ({ x }) => x >= label.x - SAME_COLUMN && x <= value.x + SAME_BLOCK,
      );
      const [first] = here;
      if (first === undefined || first.x > furthest) continue;
      if (this.labels.opens(first) || this.isLabelled(first)) return null;
      const labelled = here.findIndex((piece) => this.labels.opens(piece));
      const line = (labelled === -1 ? here : here.slice(0, labelled))
        .map(({ text }) => text)
        .join(" ");
      if (!saysNothing(line)) return line;
      above = first;
    }
    return null;
  }

  /** Whether the piece before this one is a label that still wants its value. */
  private isLabelled(piece: RulePiece): boolean {
    const before = this.board
      .piecesIn(piece.page, piece.row)
      .findLast(({ x }) => x < piece.x);
    if (before === undefined || this.isAcross(before, piece)) return false;
    const [label] = this.labels.in(before);
    return label?.from === 0 && saysNothing(before.text.slice(label.to));
  }

  private isRightUnder(above: RulePiece, below: RulePiece): boolean {
    const upper = this.boxOf(above);
    const lower = this.boxOf(below);
    if (upper === null || lower === null) return false;
    const [, top, , height] = upper;
    return lower[1] - (top + height) <= LINE_GAP * height;
  }
}
