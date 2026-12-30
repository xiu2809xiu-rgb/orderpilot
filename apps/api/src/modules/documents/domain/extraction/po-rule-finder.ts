import type {
  DocumentFieldCertainty,
  DocumentValueKind,
} from "@orderpilot/shared";
import {
  INCOTERM_CODES,
  POINTER_STARTS,
  POINTER_WORDS,
  SUPPLIER_CAPTIONS,
  type LabelTarget,
} from "./po-rule-words.js";
import { PO_VOCABULARY, type RuleVocabulary } from "./rule-vocabulary.js";
import {
  wordsOf,
  type LabelMatcher,
  type PieceLabel,
  type RuleBoard,
  type RulePiece,
} from "./po-rule-pieces.js";
import { ValueNormaliser } from "./value-normaliser.js";

// Where the value of a label is: in the rest of its own piece, in the piece to
// its right, or in the piece below. The finder only proposes. The assembler of
// ADR 0078 reads each value again from the page and judges it.

/** A value the reader found, the pieces it is printed in, and how sure the rules are of it. */
export interface Candidate {
  readonly text: string;
  readonly ids: readonly string[];
  /** The first piece, which says how near the top of the document it is. */
  readonly at: RulePiece;
  readonly certainty: DocumentFieldCertainty;
  /** Two candidates with the same key are the same value. */
  readonly key: string;
}

export interface TableEdge {
  readonly page: number;
  readonly row: number;
}

/** The left edges that count as one column: a number is often right-aligned, so it gets more room. */
const TOLERANCE = { text: 3, number: 8, clause: 6, address: 3, line: 2 };
const BELOW_ROWS = 2;
const MAX_ADDRESS_LINES = 6;
const MAX_ADDRESS_GAP = 2;

/** One line of an address, and the piece it is printed in. */
interface AddressLine {
  readonly text: string;
  readonly piece: RulePiece;
}

const hasLetter = (text: string): boolean => /\p{L}/u.test(text);
const wordCount = (text: string): number =>
  text.split(/\s+/).filter(Boolean).length;

/** "See terms, page 2" and "As per attached" point at a value: they are not one. */
export function isPointer(text: string): boolean {
  const words = wordsOf(text).map((word) => word.w);
  const starts = POINTER_STARTS.some((phrase) => {
    const own = phrase.split(" ");
    return own.every((w, at) => words[at] === w);
  });
  const page = words.some((w, at) => {
    if (w !== "page" && w !== "pg" && w !== "pages") return false;
    return /^\d/.test(words[at + 1] ?? "");
  });
  return starts || page || words.some((w) => POINTER_WORDS.includes(w));
}

/** What a person would call the same value: spacing, case and punctuation do not tell two apart. */
const looseKey = (text: string): string =>
  wordsOf(text)
    .map((word) => word.w)
    .join(" ");

export class ValueFinder {
  private readonly normaliser = new ValueNormaliser();

  constructor(
    private readonly board: RuleBoard,
    private readonly labels: LabelMatcher,
    private readonly inTable: (page: number, row: number) => boolean,
    /** Where the item table starts, or null when there is none. */
    private readonly tableTop: TableEdge | null,
    private readonly vocabulary: RuleVocabulary = PO_VOCABULARY,
  ) {}

  /** Every label of a field outside the item table, in reading order. */
  hitsOf(target: LabelTarget): { piece: RulePiece; label: PieceLabel }[] {
    return this.board.pieces.flatMap((piece) => {
      const label = this.labels.of(piece);
      if (label?.target !== target) return [];
      if (this.inTable(piece.page, piece.row)) return [];
      if (
        label.bare &&
        target === this.vocabulary.bareNumber.target &&
        !this.aboveTable(piece)
      ) {
        return [];
      }
      return [{ piece, label }];
    });
  }

  private aboveTable(piece: RulePiece): boolean {
    const top = this.tableTop;
    if (top === null) return true;
    return (
      piece.page < top.page || (piece.page === top.page && piece.row < top.row)
    );
  }

  /** The candidates of a one-value field: one for each label that has a value near it. */
  scalar(target: LabelTarget, kind: DocumentValueKind): Candidate[] {
    return this.hitsOf(target).flatMap(({ piece, label }) => {
      const found = this.valueOf(piece, label, kind, target);
      return found === null ? [] : [found];
    });
  }

  private valueOf(
    piece: RulePiece,
    label: PieceLabel,
    kind: DocumentValueKind,
    target: LabelTarget,
  ): Candidate | null {
    const base: DocumentFieldCertainty = label.loose ? "probable" : "clear";
    if (label.rest !== "") {
      // The piece has its own words: if they are not a value, nothing else is looked at.
      const own = this.judge(kind, target, label.rest);
      return own === null
        ? null
        : this.candidate(kind, label.rest, [piece.id], piece, base, own);
    }
    if (label.bare && target === this.vocabulary.bareNumber.target) {
      return null;
    }
    const right = this.board.rightOf(piece);
    if (right !== null && this.usable(right, kind, target) !== null) {
      return this.fromPiece(right, kind, target, base);
    }
    const tolerance = this.toleranceOf(kind, label);
    const below = this.board.below(piece, tolerance, BELOW_ROWS);
    if (below !== null && this.usable(below.piece, kind, target) !== null) {
      return this.fromPiece(
        below.piece,
        kind,
        target,
        below.distance === 1 ? base : "probable",
      );
    }
    return null;
  }

  private toleranceOf(kind: DocumentValueKind, label: PieceLabel): number {
    if (kind === "money" || kind === "quantity") return TOLERANCE.number;
    return label.clause ? TOLERANCE.clause : TOLERANCE.text;
  }

  private fromPiece(
    piece: RulePiece,
    kind: DocumentValueKind,
    target: LabelTarget,
    base: DocumentFieldCertainty,
  ): Candidate | null {
    const verdict = this.usable(piece, kind, target);
    return verdict === null
      ? null
      : this.candidate(kind, piece.text, [piece.id], piece, base, verdict);
  }

  private candidate(
    kind: DocumentValueKind,
    text: string,
    ids: readonly string[],
    at: RulePiece,
    base: DocumentFieldCertainty,
    verdict: "ok" | "ambiguous",
  ): Candidate {
    return {
      text,
      ids,
      at,
      certainty: verdict === "ambiguous" ? "unsure" : base,
      key: this.keyOf(kind, text),
    };
  }

  private keyOf(kind: DocumentValueKind, text: string): string {
    if (kind === "text" || kind === "address") return looseKey(text);
    const read = this.normaliser.read(kind, text);
    return read.ok ? read.value : looseKey(text);
  }

  /**
   * A piece next to a label may be its value. A label, a caption, a piece of
   * the item table, a pointer, and (for words) a row of capitals are not.
   * Kinds that a reader of their own checks (dates, amounts, currencies,
   * incoterms) are exempt from the row of capitals: they are judged by it.
   */
  private usable(
    piece: RulePiece,
    kind: DocumentValueKind,
    target: LabelTarget,
  ): "ok" | "ambiguous" | null {
    if (this.inTable(piece.page, piece.row)) return null;
    if (this.labels.of(piece) !== null) return null;
    const ownReader = kind !== "text" || target === "incoterms";
    if (!ownReader && this.board.isCapsRow(piece.page, piece.row)) return null;
    return this.judge(kind, target, piece.text);
  }

  /** Whether a text is a value of this kind, "ambiguous" when it can be read two ways. */
  private judge(
    kind: DocumentValueKind,
    target: LabelTarget,
    text: string,
  ): "ok" | "ambiguous" | null {
    if (isPointer(text)) return null;
    if (kind === "text") return this.wordsFit(target, text) ? "ok" : null;
    if (kind === "address") return hasLetter(text) ? "ok" : null;
    const read = this.normaliser.read(kind, text);
    if (read.ok) return "ok";
    const ambiguous =
      read.problem === "date_ambiguous" || read.problem === "number_ambiguous";
    return ambiguous ? "ambiguous" : null;
  }

  private wordsFit(target: LabelTarget, text: string): boolean {
    const count = wordCount(text);
    switch (target) {
      case "poNumber":
      case "piNumber":
      case "invoiceNumber":
      case "packingListNumber":
      case "customerNumber":
        return /\d/.test(text) && count <= 3 && text.length <= 40;
      case "incoterms": {
        const words = wordsOf(text).map((word) => word.w);
        return (
          INCOTERM_CODES.some((code) => words.includes(code)) ||
          text.toLowerCase().includes("ex works")
        );
      }
      case "customerName":
        return hasLetter(text) && count <= 10 && !/\bspectra\b/i.test(text);
      case "buyerContact":
        return hasLetter(text) && count <= 6 && !/\d/.test(text);
      default:
        return /[\p{L}\p{N}]/u.test(text) && count <= 20;
    }
  }

  /** The candidates of an address, or of a customer's name with one below: each label's first line and the lines that stand under it. */
  address(target: "billTo" | "shipTo" | "customerName"): Candidate[] {
    return this.hitsOf(target).flatMap(({ piece, label }) => {
      const lines = this.blockOf(piece, label);
      const [first] = lines;
      if (first === undefined) return [];
      const text = lines.map((line) => line.text).join("\n");
      return [
        {
          text,
          ids: [...new Set(lines.map((line) => line.piece.id))],
          at: first.piece,
          certainty: label.loose ? ("probable" as const) : ("clear" as const),
          key: looseKey(text),
        },
      ];
    });
  }

  /** Every piece of a supplier's block (its name, its address): none of them is the customer. */
  supplierPieceIds(): Set<string> {
    const ids = new Set<string>();
    for (const piece of this.board.pieces) {
      const label = this.labels.of(piece);
      if (label === null || !SUPPLIER_CAPTIONS.includes(label.phrase)) continue;
      ids.add(piece.id);
      for (const line of this.blockOf(piece, label)) ids.add(line.piece.id);
    }
    return ids;
  }

  private usableLine(piece: RulePiece): boolean {
    return (
      !this.inTable(piece.page, piece.row) &&
      this.labels.of(piece) === null &&
      !this.board.isCapsRow(piece.page, piece.row) &&
      !isPointer(piece.text) &&
      /[\p{L}\p{N}]/u.test(piece.text)
    );
  }

  /**
   * The lines of an address: the first is the rest of the label's own piece,
   * else the piece to its right, else the piece below. The next are the pieces
   * at the first one's left edge, until a label, a caption, the next entry, the
   * item table, a gap of more than two rows, or six lines.
   */
  private blockOf(piece: RulePiece, label: PieceLabel): AddressLine[] {
    const first = this.firstLine(piece, label);
    if (first === null) return [];
    const lines: AddressLine[] = [first];
    let last = first.piece.row;
    const edge = first.piece.x;
    for (const row of this.board.rowsOf(piece.page)) {
      if (row <= last) continue;
      if (lines.length >= MAX_ADDRESS_LINES) break;
      if (row - last - 1 > MAX_ADDRESS_GAP) break;
      if (this.inTable(piece.page, row)) break;
      const here = this.board
        .piecesIn(piece.page, row)
        .find((p) => Math.abs(p.x - edge) <= TOLERANCE.line);
      if (here === undefined) continue;
      if (!this.usableLine(here) || this.startsEntry(piece, first, row)) break;
      lines.push({ text: here.text, piece: here });
      last = row;
    }
    return lines;
  }

  /**
   * Whether a row is an entry of its own where the values stand beside their
   * labels: something stands in the label's column. "Ship to | Demo Store" under
   * "Bill to | Demo Customer" is no line of the first address, although both
   * values share a left edge.
   */
  private startsEntry(label: RulePiece, first: AddressLine, row: number) {
    const isBeside = first.piece !== label && first.piece.row === label.row;
    return (
      isBeside &&
      this.board
        .piecesIn(label.page, row)
        .some((p) => Math.abs(p.x - label.x) <= TOLERANCE.line)
    );
  }

  private firstLine(piece: RulePiece, label: PieceLabel): AddressLine | null {
    if (label.rest !== "") {
      return isPointer(label.rest) ? null : { text: label.rest, piece };
    }
    const right = this.board.rightOf(piece);
    if (right !== null && this.usableLine(right)) {
      return { text: right.text, piece: right };
    }
    const below = this.board.below(piece, TOLERANCE.address, BELOW_ROWS);
    return below !== null && this.usableLine(below.piece)
      ? { text: below.piece.text, piece: below.piece }
      : null;
  }
}

/** The one value of several candidates: the same value counts once, and two different ones are "unsure". */
export function oneOf(candidates: readonly Candidate[]): Candidate | null {
  const ordered = [...candidates].sort((a, b) => a.at.order - b.at.order);
  const [top] = ordered;
  if (top === undefined) return null;
  const different = new Set(ordered.map((c) => c.key));
  if (different.size > 1) return { ...top, certainty: "unsure" };
  const clear = ordered.some((c) => c.certainty === "clear");
  const unsure = ordered.some((c) => c.certainty === "unsure");
  if (unsure) return { ...top, certainty: "unsure" };
  return clear ? { ...top, certainty: "clear" } : top;
}
