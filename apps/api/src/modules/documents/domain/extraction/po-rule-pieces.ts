import {
  CURRENCY_CODES,
  FILLER_STARTS,
  MAX_REST_WORDS,
  SIGNATURE_WORDS,
  type LabelTarget,
} from "./po-rule-words.js";
import { PO_VOCABULARY, type RuleVocabulary } from "./rule-vocabulary.js";
import type { PromptPage } from "./po-prompt-parser.js";
import { plainText } from "./prompt-text.js";

// The page as the rule reader sees it: the pieces a person can see, in rows,
// each with its left edge in whole percent. It knows nothing of a file, a
// name or an order, and it never looks a value up.

export interface RulePiece {
  readonly id: string;
  readonly page: number;
  readonly row: number;
  /** Left edge in percent of the page width. */
  readonly x: number;
  readonly text: string;
  /** Reading order across the document. */
  readonly order: number;
}

export interface Word {
  readonly w: string;
  readonly start: number;
  readonly end: number;
}

const WORD = /[\p{L}\p{N}%]+|#/gu;

/** The words of a text in lower case, with where each stands, so a rest can be cut exactly. */
export function wordsOf(text: string): Word[] {
  return [...text.matchAll(WORD)].map((found) => ({
    w: found[0].toLowerCase(),
    start: found.index,
    end: found.index + found[0].length,
  }));
}

const keyOf = (page: number, row: number): string =>
  `${String(page)}:${String(row)}`;

export interface BelowHit {
  readonly piece: RulePiece;
  /** How many printed rows down it is, 1 or more. */
  readonly distance: number;
}

/** Every visible piece of the document, found again by row and by position. */
export class RuleBoard {
  readonly pieces: readonly RulePiece[];
  private readonly rows = new Map<string, readonly RulePiece[]>();
  private readonly rowNumbers = new Map<number, readonly number[]>();

  /** Hidden pieces are skipped: a reader that cannot be sure a person sees a piece does not use it. */
  constructor(pages: readonly PromptPage[]) {
    const all: RulePiece[] = [];
    for (const page of pages) {
      const numbers: number[] = [];
      for (const row of page.rows) {
        const here = row.segments
          .filter((s) => !s.hidden && plainText(s.text) !== "")
          .sort((a, b) => a.x - b.x)
          .map((s): RulePiece => ({
            id: s.id,
            page: page.pageNo,
            row: row.row,
            x: s.x,
            text: plainText(s.text),
            order: 0,
          }));
        if (here.length === 0) continue;
        numbers.push(row.row);
        const numbered = here.map((p, at) => ({
          ...p,
          order: all.length + at,
        }));
        this.rows.set(keyOf(page.pageNo, row.row), numbered);
        all.push(...numbered);
      }
      this.rowNumbers.set(
        page.pageNo,
        [...new Set(numbers)].sort((a, b) => a - b),
      );
    }
    this.pieces = all;
  }

  pageNumbers(): number[] {
    return [...this.rowNumbers.keys()].sort((a, b) => a - b);
  }

  rowsOf(page: number): readonly number[] {
    return this.rowNumbers.get(page) ?? [];
  }

  piecesIn(page: number, row: number): readonly RulePiece[] {
    return this.rows.get(keyOf(page, row)) ?? [];
  }

  /** The next piece to the right on the same row, if any. */
  rightOf(piece: RulePiece): RulePiece | null {
    return (
      this.piecesIn(piece.page, piece.row).find((p) => p.x > piece.x) ?? null
    );
  }

  /**
   * The nearest piece below within `maxRows` printed rows whose left edge is
   * within `tolerance` of this one's. The first row that has one decides.
   */
  below(piece: RulePiece, tolerance: number, maxRows: number): BelowHit | null {
    for (const row of this.rowsOf(piece.page)) {
      if (row <= piece.row) continue;
      if (row - piece.row > maxRows) return null;
      const near = this.piecesIn(piece.page, row)
        .filter((p) => Math.abs(p.x - piece.x) <= tolerance)
        .sort((a, b) => Math.abs(a.x - piece.x) - Math.abs(b.x - piece.x));
      const [first] = near;
      if (first !== undefined) {
        return { piece: first, distance: row - piece.row };
      }
    }
    return null;
  }

  /** A row whose every piece is in capitals, with letters and no digit, is a row of captions. */
  isCapsRow(page: number, row: number): boolean {
    const here = this.piecesIn(page, row);
    return (
      here.length > 0 &&
      here.every(
        (p) =>
          /\p{L}/u.test(p.text) &&
          !/\d/.test(p.text) &&
          p.text === p.text.toUpperCase(),
      )
    );
  }
}

/** What a piece is, as a label or a caption. */
export interface PieceLabel {
  /** The field it labels, or null for a caption. */
  readonly target: LabelTarget | null;
  readonly caption: boolean;
  readonly loose: boolean;
  /** "no", "number" or "date" alone: it counts only with more evidence. */
  readonly bare: boolean;
  /** It came after a clause number ("1. Payment terms"). */
  readonly clause: boolean;
  /** What follows the label in its own piece, after a colon, a dash or a space. */
  readonly rest: string;
  /** A currency code that stood after the label ("TOTAL (USD)"). */
  readonly code: string | null;
  /** The label's words, in lower case: "ship from". */
  readonly phrase: string;
}

interface Entry {
  readonly words: readonly string[];
  readonly target: LabelTarget | null;
  readonly caption: boolean;
  readonly loose: boolean;
  readonly bare: boolean;
}

const normalise = (phrase: string): string[] =>
  wordsOf(phrase).map((word) => word.w);

/** Longest first, so "po date" is never read as "po" with "date" left over. */
function entriesOf(vocabulary: RuleVocabulary): readonly Entry[] {
  const { bareNumber, bareDate } = vocabulary;
  return [
    ...vocabulary.labelRows.flatMap((row) =>
      row.labels.map((label): Entry => ({
        words: normalise(label),
        target: row.target,
        caption: false,
        loose: row.loose.includes(label),
        bare: false,
      })),
    ),
    ...vocabulary.captions.map((caption): Entry => ({
      words: normalise(caption),
      target: null,
      caption: true,
      loose: false,
      bare: false,
    })),
    ...bareNumber.labels.map((label): Entry => ({
      words: normalise(label),
      target: bareNumber.target,
      caption: false,
      loose: true,
      bare: true,
    })),
    ...bareDate.labels.map((label): Entry => ({
      words: normalise(label),
      target: bareDate.target,
      caption: false,
      loose: true,
      bare: true,
    })),
  ].sort((a, b) => b.words.length - a.words.length);
}

/** "(30%)" right after a label: the label's own note. */
const PERCENT_NOTE = /^\(\s*\d{1,3}(?:\.\d+)?\s*%\s*\)\s*/u;
const CLAUSE_NUMBER = /^\d{1,2}[.)]\s+(?=\p{L})/u;
const LEADING_SEPARATORS = /^[\s:;,.\p{Pd}]+/u;

const startsWith = (
  words: readonly Word[],
  entry: readonly string[],
): boolean =>
  words.length >= entry.length && entry.every((w, at) => words[at]?.w === w);

/** Finds the label, or the caption, that a piece starts with. */
export class LabelMatcher {
  private readonly cache = new Map<string, PieceLabel | null>();
  private readonly entries: readonly Entry[];

  constructor(
    private readonly board: RuleBoard,
    private readonly vocabulary: RuleVocabulary = PO_VOCABULARY,
  ) {
    this.entries = entriesOf(vocabulary);
  }

  of(piece: RulePiece): PieceLabel | null {
    if (!this.cache.has(piece.id)) this.cache.set(piece.id, this.find(piece));
    return this.cache.get(piece.id) ?? null;
  }

  private find(piece: RulePiece): PieceLabel | null {
    const clause = CLAUSE_NUMBER.exec(piece.text);
    const from = clause?.[0].length ?? 0;
    const words = wordsOf(piece.text).filter((w) => w.start >= from);
    // The label with a code after it comes first: "TOTAL (USD)" is a total's label, not "total" with "(USD)" as its value.
    const coded = this.withCode(piece, words, clause !== null);
    if (coded !== null) return coded;
    const direct = this.entries.find((e) => startsWith(words, e.words));
    if (direct !== undefined) {
      return this.labelled(piece, direct, words, direct.words.length, {
        clause: clause !== null,
        code: null,
      });
    }
    return null;
  }

  /** "TOTAL (USD)" and "Total in USD": the label alone, then a currency code. */
  private withCode(
    piece: RulePiece,
    words: readonly Word[],
    clause: boolean,
  ): PieceLabel | null {
    const last = words[words.length - 1];
    if (last === undefined || words.length < 2) return null;
    if (!CURRENCY_CODES.includes(last.w)) return null;
    const before = words.slice(0, -1);
    const bare =
      before[before.length - 1]?.w === "in" ? before.slice(0, -1) : before;
    const entry = this.entries.find(
      (e) =>
        !e.bare && e.words.length === bare.length && startsWith(bare, e.words),
    );
    if (entry === undefined) return null;
    return {
      target: entry.target,
      caption: entry.caption,
      loose: entry.loose,
      bare: false,
      clause,
      rest: "",
      code: last.w.toUpperCase(),
      phrase: entry.words.join(" "),
    };
  }

  private labelled(
    piece: RulePiece,
    entry: Entry,
    words: readonly Word[],
    used: number,
    extra: { clause: boolean; code: string | null },
  ): PieceLabel | null {
    const lastWord = words[used - 1];
    const tail = piece.text.slice(lastWord?.end ?? 0);
    let rest = tail.replace(LEADING_SEPARATORS, "").trim();
    for (const filler of FILLER_STARTS) {
      if (rest.toLowerCase().startsWith(`${filler} `)) {
        rest = rest.slice(filler.length).trim();
      }
    }
    if (this.vocabulary.percentInLabel) rest = rest.replace(PERCENT_NOTE, "");
    // A long sentence that happens to start with a label is prose, not a label.
    if (rest.split(/\s+/).filter(Boolean).length > MAX_REST_WORDS) return null;
    if (entry.bare && !this.bareHolds(piece, entry, rest)) return null;
    return {
      target: entry.target,
      caption: entry.caption,
      loose: entry.loose,
      bare: entry.bare,
      clause: extra.clause,
      rest,
      code: extra.code,
      phrase: entry.words.join(" "),
    };
  }

  /** "No. 4800" is a PO number and "No substitutions." is not. A date beside a signature is not the PO's. */
  private bareHolds(piece: RulePiece, entry: Entry, rest: string): boolean {
    if (entry.target === this.vocabulary.bareNumber.target) {
      const tokens = rest.split(/\s+/).filter(Boolean);
      return (
        tokens.length > 0 &&
        tokens.length <= 2 &&
        /\d/.test(rest) &&
        tokens[0]?.toLowerCase() !== "of"
      );
    }
    const row = this.board.piecesIn(piece.page, piece.row);
    return !row.some((p) =>
      wordsOf(p.text).some((word) => SIGNATURE_WORDS.includes(word.w)),
    );
  }
}
