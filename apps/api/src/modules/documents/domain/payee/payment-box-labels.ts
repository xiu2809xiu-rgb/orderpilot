import { wordsOf, type RulePiece } from "../extraction/po-rule-pieces.js";
import { BOX_LABELS, type BoxLabel } from "./payment-box-words.js";

/** A label found inside a piece, and where it stands in the piece's text. */
export interface LabelHit {
  readonly label: BoxLabel;
  readonly from: number;
  readonly to: number;
  readonly colon: boolean;
}

/** What stands after a label, up to the next one that ends it. */
export interface LabelZone {
  readonly text: string;
  /** No label ends it, so an empty one may have its value in a piece beside it or below. */
  readonly open: boolean;
}

/**
 * No printed line is longer, and a spreadsheet's cell with a whole payment box
 * in it is not either. The rest of a longer piece is not looked at, so a piece
 * made of a hundred thousand labels costs no more than a page of text.
 */
export const LONGEST_PIECE = 2_000;

const COLON_NEXT = /^\s*[:：]/u;

/** The labels by their first word, longest first within it. */
const BY_FIRST_WORD = new Map<string, BoxLabel[]>();
for (const label of BOX_LABELS) {
  const [first] = label.words;
  if (first === undefined) continue;
  BY_FIRST_WORD.set(first, [...(BY_FIRST_WORD.get(first) ?? []), label]);
}

/** The labels of every piece of a document from left to right: one piece often holds a whole payment box. */
export class PaymentBoxLabels {
  private readonly found = new Map<string, readonly LabelHit[]>();

  in(piece: RulePiece): readonly LabelHit[] {
    const known = this.found.get(piece.id);
    if (known !== undefined) return known;
    const hits = this.scan(piece.text.slice(0, LONGEST_PIECE));
    this.found.set(piece.id, hits);
    return hits;
  }

  /** The text after a piece's label, up to the next label that `ends` it. */
  zoneAfter(
    piece: RulePiece,
    hit: LabelHit,
    ends: (next: LabelHit) => boolean,
  ): LabelZone {
    const next = this.in(piece).find(
      (other) => other.from >= hit.to && ends(other),
    );
    return {
      text: piece.text.slice(hit.to, next?.from ?? LONGEST_PIECE),
      open: next === undefined,
    };
  }

  private scan(text: string): LabelHit[] {
    const words = wordsOf(text);
    const hits: LabelHit[] = [];
    for (let at = 0; at < words.length; at += 1) {
      const first = words[at];
      if (first === undefined) break;
      for (const label of BY_FIRST_WORD.get(first.w) ?? []) {
        const last = words[at + label.words.length - 1];
        if (last === undefined) continue;
        if (!label.words.every((w, i) => words[at + i]?.w === w)) continue;
        const colon = COLON_NEXT.test(text.slice(last.end, last.end + 8));
        const alone = label.words.length === words.length;
        if (label.weak && !colon && !alone) continue;
        hits.push({ label, from: first.start, to: last.end, colon });
        at += label.words.length - 1;
        break;
      }
    }
    return hits;
  }
}
