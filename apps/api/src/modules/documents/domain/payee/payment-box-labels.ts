import { wordsOf, type RulePiece } from "../extraction/po-rule-pieces.js";
import { BOX_LABELS, type BoxLabel } from "./payment-box-words.js";

/** A label found inside a piece, and where it stands in the piece's text. */
export interface LabelHit {
  readonly label: BoxLabel;
  readonly from: number;
  readonly to: number;
  readonly colon: boolean;
  /** No letter stands before it in its piece, so it is no word of a sentence. */
  readonly opens: boolean;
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
const NUMBER_NEXT = /^[\s.#]*[A-Za-z]{0,4}[0-9]{2}/;
const HAS_LETTER = /\p{L}/u;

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

  /** Whether a piece starts with a label, so that what it says is another value's. */
  opens(piece: RulePiece): boolean {
    return this.in(piece)[0]?.from === 0;
  }

  /** The text of a piece from a place in it, up to the next label that `ends` it. */
  zone(
    piece: RulePiece,
    from: number,
    ends: (next: LabelHit) => boolean = () => true,
  ): LabelZone {
    const next = this.in(piece).find((hit) => hit.from >= from && ends(hit));
    return {
      text: piece.text.slice(from, next?.from ?? LONGEST_PIECE),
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
        const rest = text.slice(last.end, last.end + 12);
        const hit: LabelHit = {
          label,
          from: first.start,
          to: last.end,
          colon: COLON_NEXT.test(rest),
          opens: !HAS_LETTER.test(text.slice(0, first.start)),
        };
        const alone = label.words.length === words.length;
        if (!alone && !counts(hit, rest)) continue;
        hits.push(hit);
        at += label.words.length - 1;
        break;
      }
    }
    return hits;
  }
}

/** Whether these words are a label where they stand, for one that shares its piece with other words. */
function counts({ label, colon, opens }: LabelHit, rest: string): boolean {
  if (label.place === "anywhere") return true;
  if (label.place === "number") return colon || NUMBER_NEXT.test(rest);
  return colon && (label.place === "colon" || opens);
}
