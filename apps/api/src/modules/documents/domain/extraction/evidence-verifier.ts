import {
  DOCUMENT_HIDDEN_REASONS,
  type DocumentLegibility,
} from "@orderpilot/shared";
import type { Box, HiddenReason } from "../text-layer.js";
import {
  SegmentIndex,
  worstLegibility,
  type IndexedSegment,
  type ReadPage,
} from "./segment-index.js";
import { plainText } from "./prompt-text.js";
import {
  CLOSE_MAX_QUOTE,
  CLOSE_MAX_TEXT,
  CLOSE_MIN,
  CLOSE_SIMILARITY,
  countSquashed,
  findClose,
  findExact,
  findSquashed,
  matchTextOf,
  quoteOf,
  type MatchText,
  type Span,
  type WorkBudget,
} from "./text-match.js";

// The model points at pieces of text and the server reads the value there:
// whatever a model quotes, the value, the page and the box come from the
// segments of the stored page, never from the model (ADR 0078, decision 3).

export const MAX_IDS_PER_CELL = 12;
export const MAX_QUOTE_CHARACTERS = 2_000;
/** A span under this share of one segment gets a box of its own. */
export const NARROW_BELOW = 0.7;
/** Steps of close matching for one document: past it a field is absent, which only lowers a score. */
export const MAX_MATCH_WORK = 20_000_000;
export { CLOSE_MAX_QUOTE, CLOSE_MAX_TEXT, CLOSE_MIN, CLOSE_SIMILARITY };

const BOX_DECIMALS = 5;
const ID_FORM =
  /^\[?(s[1-9]\d{0,6})(?:@\d{1,3})?(?: hidden)?(?: model-read)?\]?$/;

export interface Spot {
  readonly page: number;
  readonly row: number;
}

export interface Evidence {
  readonly outcome: "exact" | "normalised" | "relocated" | "close" | "absent";
  /** The segments the value is printed in, in document order. */
  readonly segmentIds: readonly string[];
  readonly page: number | null;
  readonly box: Box | null;
  /** The page's own text of the value, never the model's. */
  readonly printed: string | null;
  readonly hidden: readonly HiddenReason[];
  readonly rotated: boolean;
  /** The least legible of the cited lines a vision model read, or null when none was model-read (ADR 0085). */
  readonly modelRead: DocumentLegibility | null;
  /** A cited id was malformed, unknown, repeated past the limit, or on another page. */
  readonly idsDropped: boolean;
  readonly spots: readonly Spot[];
}

/** How a kind of value is printed: a number comes from one piece, a single-row key from one row. */
export interface VerifyRule {
  readonly onePiece: boolean;
  readonly oneRow: boolean;
  /**
   * A number: a minus sign right before the cited text, or brackets right
   * around it, are part of it. A model that quotes 50.00 for a printed -50.00
   * or (50.00) must not get a value that looks certain and has lost its sign.
   */
  readonly signed?: boolean;
}

/** Part of one segment's text, by offsets in that text. */
interface Piece {
  readonly entry: IndexedSegment;
  readonly start: number;
  readonly end: number;
}

/** One stretch of cited segments that a match may span, with where each starts in the joined text. */
interface Run {
  readonly match: MatchText;
  readonly parts: readonly { entry: IndexedSegment; from: number }[];
}

const round = (n: number): number => {
  const scale = 10 ** BOX_DECIMALS;
  return Math.round(n * scale) / scale;
};

// Any single character that NFKC folds to a minus, as the number reader does,
// so the fullwidth and small hyphen-minus are signs here too.
const isMinusSign = (character: string): boolean => {
  const folded = character.normalize("NFKC");
  return folded === "-" || folded === "\u2212";
};
const OPENING_BRACKET = /^\p{Ps}$/u;
const CLOSING_BRACKET = /^\p{Pe}$/u;
const LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u;

/** The piece with a minus sign right before it, unless that sign follows a letter or a digit. */
function withMinus(piece: Piece): Piece {
  const { text } = piece.entry.segment;
  const sign = text.charAt(piece.start - 1);
  if (piece.start === 0 || !isMinusSign(sign)) return piece;
  const before = Array.from(text.slice(0, piece.start - 1)).pop();
  if (before !== undefined && LETTER_OR_DIGIT.test(before)) return piece;
  return { ...piece, start: piece.start - 1 };
}

/** The piece with an opening bracket right before it and a closing one right after it, both or neither. */
function withBrackets(piece: Piece): Piece {
  const { text } = piece.entry.segment;
  const open = text.charAt(piece.start - 1);
  const close = text.charAt(piece.end);
  return piece.start > 0 &&
    OPENING_BRACKET.test(open) &&
    CLOSING_BRACKET.test(close)
    ? { ...piece, start: piece.start - 1, end: piece.end + 1 }
    : piece;
}

/** The pieces of a number with its sign: -50.00, (50.00) and the unlikely (-50.00) and -(50.00). */
function signed(pieces: Piece[], rule: VerifyRule): Piece[] {
  const [only] = pieces;
  if (rule.signed !== true || only === undefined || pieces.length !== 1) {
    return pieces;
  }
  return [withMinus(withBrackets(withMinus(only)))];
}

const sameRow = (a: IndexedSegment, b: IndexedSegment): boolean =>
  a.pageNo === b.pageNo && a.segment.row === b.segment.row;

/** True when the next cited segment may go on in the same run as the last one. */
function joined(
  last: IndexedSegment,
  next: IndexedSegment,
  rule: VerifyRule,
): boolean {
  if (rule.onePiece) return false;
  if (!sameRow(last, next)) return !rule.oneRow;
  // An uncited segment between two cited ones of a row breaks the run.
  return next.order - last.order === 1;
}

export class EvidenceVerifier {
  private readonly index: SegmentIndex;

  constructor(
    pages: readonly ReadPage[],
    private readonly budget: WorkBudget = { left: MAX_MATCH_WORK },
  ) {
    this.index = new SegmentIndex(pages);
  }

  verify(
    cell: { readonly text: string; readonly at: readonly string[] },
    rule: VerifyRule,
  ): Evidence {
    if (cell.text.length > MAX_QUOTE_CHARACTERS) return this.absent(false);
    const { kept, dropped } = this.keptIds(cell.at);
    const runs = this.runsOf(kept, rule);
    // Folded once: a quote is looked for in every run and, past the ids, in
    // every segment of the document.
    const quote = quoteOf(cell.text);
    const exact = this.inRuns(runs, (hay) =>
      findExact(hay, quote, this.budget),
    );
    if (exact !== null) {
      return this.evidenceOf("exact", signed(exact, rule), dropped);
    }
    const folded = this.inRuns(runs, (hay) =>
      findSquashed(hay, quote, this.budget),
    );
    if (folded !== null) {
      return this.evidenceOf("normalised", signed(folded, rule), dropped);
    }
    const relocated = this.relocate(cell.text, rule);
    if (relocated !== null) {
      return this.evidenceOf("relocated", signed(relocated, rule), dropped);
    }
    if (kept.length > 0) {
      const close = this.inRuns(runs, (hay) =>
        findClose(hay, quote, this.budget),
      );
      if (close !== null) {
        return this.evidenceOf("close", signed(close, rule), dropped);
      }
    }
    return this.absent(dropped);
  }

  private absent(idsDropped: boolean): Evidence {
    return {
      outcome: "absent",
      segmentIds: [],
      page: null,
      box: null,
      printed: null,
      hidden: [],
      rotated: false,
      modelRead: null,
      idsDropped,
      spots: [],
    };
  }

  /** The cited ids that name a segment, once each, on one page, at most 12, in document order. */
  private keptIds(cited: readonly string[]): {
    kept: IndexedSegment[];
    dropped: boolean;
  } {
    const kept = new Map<string, IndexedSegment>();
    let page: number | null = null;
    let dropped = false;
    for (const raw of cited) {
      const id = ID_FORM.exec(raw.trim())?.[1];
      const entry = id === undefined ? undefined : this.index.get(id);
      if (entry === undefined) {
        dropped = true;
      } else if (!kept.has(entry.segment.id)) {
        page ??= entry.pageNo;
        if (kept.size >= MAX_IDS_PER_CELL || page !== entry.pageNo) {
          dropped = true;
        } else {
          kept.set(entry.segment.id, entry);
        }
      }
    }
    return {
      kept: [...kept.values()].sort((a, b) => a.order - b.order),
      dropped,
    };
  }

  /**
   * Stretches of kept segments that one match may span. A new run starts at
   * every segment for a one-piece value, at every change of row for a
   * single-row key, and wherever an uncited segment of the same row lies
   * between two cited ones: no match may cross it.
   */
  private runsOf(kept: readonly IndexedSegment[], rule: VerifyRule): Run[] {
    const groups: IndexedSegment[][] = [];
    for (const entry of kept) {
      const group = groups[groups.length - 1];
      const last = group?.[group.length - 1];
      if (
        group !== undefined &&
        last !== undefined &&
        joined(last, entry, rule)
      ) {
        group.push(entry);
      } else {
        groups.push([entry]);
      }
    }
    return groups.map((group) => {
      let joined = "";
      const parts = group.map((entry, at) => {
        const before = group[at - 1];
        if (before !== undefined) {
          joined += sameRow(before, entry) ? " " : "\n";
        }
        const from = joined.length;
        joined += entry.segment.text;
        return { entry, from };
      });
      return { match: matchTextOf(joined), parts };
    });
  }

  private inRuns(
    runs: readonly Run[],
    search: (hay: MatchText) => Span | null,
  ): Piece[] | null {
    for (const run of runs) {
      const span = search(run.match);
      if (span === null) continue;
      const pieces = run.parts.flatMap(({ entry, from }) => {
        const length = entry.segment.text.length;
        const start = Math.max(span.start - from, 0);
        const end = Math.min(span.end - from, length);
        return start < end ? [{ entry, start, end }] : [];
      });
      if (pieces.length > 0) return pieces;
    }
    return null;
  }

  /**
   * Each line of the quote in exactly one place of the document, all on one
   * page. Every search of a segment is paid for from the work budget, and a
   * budget that cannot pay is emptied and finds nothing: it fails closed, as a
   * close match does.
   */
  private relocate(quote: string, rule: VerifyRule): Piece[] | null {
    const lines = quote
      .split("\n")
      .map(plainText)
      .filter((line) => line !== "");
    if (lines.length === 0) return null;
    if ((rule.onePiece || rule.oneRow) && lines.length > 1) return null;
    const pieces = new Map<string, Piece>();
    for (const line of lines) {
      const prepared = quoteOf(line);
      if (prepared.squash === "") return null;
      let hit: Piece | null = null;
      let count = 0;
      for (const entry of this.index.all()) {
        const cost = entry.match.squash.length;
        if (this.budget.left < cost) {
          this.budget.left = 0;
          return null;
        }
        this.budget.left -= cost;
        const here = countSquashed(
          entry.match,
          prepared,
          2 - count,
          this.budget,
        );
        if (here === 0) continue;
        count += here;
        const span = findSquashed(entry.match, prepared, this.budget);
        if (count > 1 || span === null) return null;
        hit = { entry, start: span.start, end: span.end };
      }
      if (hit === null) return null;
      const earlier = pieces.get(hit.entry.segment.id);
      pieces.set(hit.entry.segment.id, {
        entry: hit.entry,
        start: Math.min(hit.start, earlier?.start ?? hit.start),
        end: Math.max(hit.end, earlier?.end ?? hit.end),
      });
    }
    const all = [...pieces.values()];
    const first = all[0];
    if (
      first === undefined ||
      all.some((p) => p.entry.pageNo !== first.entry.pageNo)
    ) {
      return null;
    }
    return all;
  }

  private evidenceOf(
    outcome: Evidence["outcome"],
    pieces: readonly Piece[],
    idsDropped: boolean,
  ): Evidence {
    const sorted = [...pieces].sort((a, b) => a.entry.order - b.entry.order);
    const entries = sorted.map((p) => p.entry);
    const hidden = new Set(entries.flatMap((e) => e.hidden));
    const spots = new Map<string, Spot>();
    for (const e of entries) {
      spots.set(`${String(e.pageNo)}:${String(e.segment.row)}`, {
        page: e.pageNo,
        row: e.segment.row,
      });
    }
    return {
      outcome,
      segmentIds: entries.map((e) => e.segment.id),
      page: sorted[0]?.entry.pageNo ?? null,
      box: this.boxOf(sorted),
      printed: this.printedOf(sorted),
      hidden: DOCUMENT_HIDDEN_REASONS.filter((r) => hidden.has(r)),
      rotated: entries.some((e) => e.rotated),
      modelRead: worstLegibility(entries),
      idsDropped,
      spots: [...spots.values()],
    };
  }

  /**
   * The union of the pieces' segment boxes. One short value in one long
   * segment gets the share of the box its characters take: the box is not
   * measured from glyphs, so this is approximate, and the web pads it.
   */
  private boxOf(pieces: readonly Piece[]): Box | null {
    const only = pieces.length === 1 ? pieces[0] : undefined;
    if (only !== undefined) {
      const { box } = only.entry.segment;
      const length = only.entry.segment.text.length;
      const share = (only.end - only.start) / length;
      if (share < NARROW_BELOW && !only.entry.rotated) {
        const width = Math.max(
          (box[2] * (only.end - only.start)) / length,
          box[2] / length,
        );
        return [
          round(box[0] + (box[2] * only.start) / length),
          round(box[1]),
          round(width),
          round(box[3]),
        ];
      }
    }
    const boxes = pieces.map((p) => p.entry.segment.box);
    if (boxes.length === 0) return null;
    const x0 = Math.min(...boxes.map((b) => b[0]));
    const y0 = Math.min(...boxes.map((b) => b[1]));
    const x1 = Math.max(...boxes.map((b) => b[0] + b[2]));
    const y1 = Math.max(...boxes.map((b) => b[1] + b[3]));
    return [round(x0), round(y0), round(x1 - x0), round(y1 - y0)];
  }

  private printedOf(pieces: readonly Piece[]): string {
    let text = "";
    let before: IndexedSegment | undefined;
    for (const { entry, start, end } of pieces) {
      if (before !== undefined) text += sameRow(before, entry) ? " " : "\n";
      text += plainText(entry.segment.text.slice(start, end));
      before = entry;
    }
    return text;
  }
}
