import { BANK_DETAIL_KEYS } from "@orderpilot/shared";
import {
  wordsOf,
  type RulePiece,
  type Word,
} from "../extraction/po-rule-pieces.js";
import { endsLikeCompany } from "../extraction/rule-parties.js";
import { saysNothing } from "./payment-box-places.js";
import {
  BOX_LABELS,
  OTHER_OWNERS,
  type BoxLabel,
  type BoxTarget,
} from "./payment-box-words.js";

/** A label found inside a piece, and where it stands in the piece's text. */
export interface LabelHit {
  readonly label: BoxLabel;
  readonly from: number;
  /**
   * Where its value can start: after its words, after a note about them in
   * brackets or in another script, and after a second label joined to it
   * ("A/C No. / IBAN").
   */
  readonly to: number;
  readonly colon: boolean;
  /** No word stands before it in its piece, so it is no word of a sentence. */
  readonly opens: boolean;
  /** False when an unknown word before it says whose account it is ("Demo Bank A/C"). */
  readonly sure: boolean;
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

const COLON_NEXT = /^[\s.]*:/;
const NUMBER_NEXT = /^[\s.#]*[A-Za-z]{0,4}[0-9]{2}/;
/** "A/C - 0000 0000 0001", "A/C USD: 0000 0000 0001". */
const ACCOUNT_NEXT =
  /^[\s.#(\p{Pd}]*(?:[A-Z]{3}(?![A-Za-z]))?[\s):\p{Pd}]*[0-9][0-9 -]{5}/u;
/** As much of a text as those two look at. */
const LOOKS_AHEAD = 24;
/** What a paper says of an account that is no longer paid to. */
const OUT_OF_USE =
  /\b(?:old|previous|previously|former|formerly|earlier|closed|cancell?ed|obsolete|inactive|dormant|invalid|expired|discontinued|replaced|superseded|no longer|not (?:in )?(?:use|used|valid|active))\b/i;
export const saysOutOfUse = (text: string): boolean => OUT_OF_USE.test(text);
/** That stands right before the label, or not far behind it. */
const CLOSE_BEFORE = 18;
const CLOSE_BY = 60;
/** A word of another script before a label is most often the same label again. */
const HAS_LETTER = /\p{Script=Latin}/u;
/** A note about a label: in brackets, the bracket that closes one, or its words in another script. */
const NOTE = /^[\s.]*(?:\([^()]{0,40}\)|\)|[\p{Lo}\p{M}]{1,12})/u;
const MOST_NOTES = 3;
/** Nothing but one of these between two labels makes them one label with two names. */
const JOINS = /^[\s.]*(?:[/&(]|(?:and|or)\s)\s*$/i;
/** One of these between two words says that they are no single label: "Beneficiary: Swift Components Ltd". */
const PARTS_LABELS = /[:;,|]/;
/** A label at the end of more words than this ends a sentence. */
const FEW_WORDS = 4;

/** The labels as a tree of words, so that thousands of them cost no more to look through than a few. */
class LabelTree {
  private readonly next = new Map<string, LabelTree>();
  private label: BoxLabel | null = null;

  static of(labels: readonly BoxLabel[]): LabelTree {
    const root = new LabelTree();
    for (const label of labels) {
      let node = root;
      for (const word of label.words) {
        let after = node.next.get(word);
        if (after === undefined) {
          after = new LabelTree();
          node.next.set(word, after);
        }
        node = after;
      }
      node.label ??= label;
    }
    return root;
  }

  /** The labels that the words of a text spell from this one on, longest first. */
  at(text: string, words: readonly Word[], place: number): BoxLabel[] {
    const found: BoxLabel[] = [];
    let last = words[place];
    let node = this.next.get(last?.w ?? "");
    for (let at = place + 1; node !== undefined; at += 1) {
      if (node.label !== null) found.unshift(node.label);
      const word = words[at];
      if (word === undefined) break;
      if (PARTS_LABELS.test(text.slice(last?.end, word.start))) break;
      last = word;
      node = node.next.get(word.w);
    }
    return found;
  }
}

const LABELS = LabelTree.of(BOX_LABELS);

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

  /** Whether a paper says beside a label or behind it that the account is out of use: "Old A/C No.", "Account No. (closed)". */
  isOutOfUse(piece: RulePiece, hit: LabelHit): boolean {
    const before = this.in(piece).findLast(({ to }) => to <= hit.from)?.to ?? 0;
    const from = Math.max(before, hit.from - CLOSE_BEFORE);
    const { text } = this.zone(piece, hit.to);
    return saysOutOfUse(
      `${piece.text.slice(from, hit.to)} ${text.slice(0, CLOSE_BY)}`,
    );
  }

  /** Whether a piece with a value, and without its label, says so. */
  saysOutOfUse(piece: RulePiece): boolean {
    return saysOutOfUse(this.zone(piece, 0).text.slice(0, CLOSE_BY));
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
      for (const label of LABELS.at(text, words, at)) {
        const hit = hitAt(text, words, at, label, hits[hits.length - 1]);
        if (hit === null) continue;
        hits.push(hit);
        at += label.words.length - 1;
        break;
      }
    }
    return joined(text, hits);
  }
}

/** A label where these words are one, or null where they are words of something else. */
function hitAt(
  text: string,
  words: readonly Word[],
  at: number,
  label: BoxLabel,
  before: LabelHit | undefined,
): LabelHit | null {
  const first = words[at];
  const last = words[at + label.words.length - 1];
  if (first === undefined || last === undefined) return null;
  const to = afterNotes(text, last.end);
  const rest = text.slice(to, to + LOOKS_AHEAD);
  const hit = {
    from: first.start,
    to,
    colon: COLON_NEXT.test(rest),
    opens: !HAS_LETTER.test(text.slice(0, first.start)),
    sure: true,
  };
  if (label.place === "joined") {
    const isJoined =
      before?.label.target === "payee" &&
      JOINS.test(text.slice(before.to, first.start));
    return isJoined ? { ...hit, label } : null;
  }
  const alone = label.words.length === words.length;
  if (HAS_OWNER.has(label.target)) {
    const owner = ownerBefore(words, at);
    if (owner !== null) {
      return { ...hit, label: { ...label, target: null }, from: owner.start };
    }
  }
  if (alone || label.place === "anywhere") return { ...hit, label };
  if (label.place === "opening") return hit.opens ? { ...hit, label } : null;
  if (label.place !== "number") {
    const counts = hit.colon && (label.place === "colon" || hit.opens);
    return counts ? { ...hit, label } : null;
  }
  if (hit.colon || NUMBER_NEXT.test(rest) || ACCOUNT_NEXT.test(rest)) {
    return { ...hit, label };
  }
  const ends = saysNothing(rest) && words.length <= FEW_WORDS;
  return ends ? { ...hit, label, sure: hit.opens } : null;
}

/** What may be somebody else's than the payee's. */
const HAS_OWNER: ReadonlySet<BoxTarget | null> = new Set<BoxTarget>([
  ...BANK_DETAIL_KEYS,
  "payee",
]);

/** "Your", "Customer's" or "DHL" right before a label: the account or its code is not the payee's. */
function ownerBefore(words: readonly Word[], at: number): Word | null {
  const before = words[at - 1];
  const owner = before?.w === "s" ? words[at - 2] : before;
  return owner !== undefined && OTHER_OWNERS.has(owner.w) ? owner : null;
}

/** Past the notes on a label, when a colon or nothing stands after them. A number or a company in brackets is a value. */
function afterNotes(text: string, end: number): number {
  let to = end;
  for (let count = 0; count < MOST_NOTES; count += 1) {
    const note = NOTE.exec(text.slice(to, to + 64))?.[0];
    if (note === undefined || /[0-9]{4}/.test(note)) break;
    if (endsLikeCompany(note)) break;
    to += note.length;
  }
  const rest = text.slice(to);
  return rest.trim() === "" || COLON_NEXT.test(rest) ? to : end;
}

/** "A/C No. / IBAN: ..." is one label with two names, so what stands after the second is the value of both. */
function joined(text: string, hits: readonly LabelHit[]): LabelHit[] {
  const made = [...hits];
  for (let at = made.length - 2; at >= 0; at -= 1) {
    const hit = made[at];
    const next = made[at + 1];
    if (hit === undefined || next === undefined) continue;
    if (!JOINS.test(text.slice(hit.to, next.from))) continue;
    made[at] = { ...hit, to: next.to, colon: next.colon };
  }
  // A label opens its piece when the one it is joined to does.
  for (let at = 1; at < made.length; at += 1) {
    const hit = made[at];
    const before = made[at - 1];
    if (hit === undefined || before === undefined) continue;
    if (before.opens && before.to === hit.to)
      made[at] = { ...hit, opens: true };
  }
  return made;
}
