import { BANK_DETAIL_KEYS, type BankDetailKey } from "@orderpilot/shared";
import type { RulePiece } from "../extraction/po-rule-pieces.js";
import {
  detailsAfter,
  detailsIn,
  holdsNumber,
  isAtStart,
} from "./bank-detail-text.js";
import type { LabelHit, PaymentBoxLabels } from "./payment-box-labels.js";
import {
  saysNone,
  saysNothing,
  type Beside,
  type Line,
  type PaymentBoxPlaces,
} from "./payment-box-places.js";
import type { Asked, DetailText } from "./printed-details.js";
import { digitsIn } from "./printed-groups.js";

/** How much a found detail counts. */
export type Standing =
  /** The payee's, as printed. */
  | "sure"
  /** It may be the payee's, so a person looks, also when a sure one is found. */
  | "maybe"
  /** Another bank's, one after other words, or one in no known shape. It counts only when nothing better is found. */
  | "unlikely";

export interface FoundDetail extends Line {
  readonly key: BankDetailKey;
  readonly standing: Standing;
}

type StandingOf = (one: DetailText, text: string) => Standing;

const atStartOr =
  (other: Standing): StandingOf =>
  (one, text) =>
    isAtStart(text, one) ? "sure" : other;

export const asMaybe = (one: FoundDetail): FoundDetail =>
  one.standing === "sure" ? { ...one, standing: "maybe" } : one;

/** One word without a colon may be a word of a sentence, like "SWIFT". */
const isClear = ({ colon, label }: LabelHit): boolean =>
  colon || label.words.length > 1;

/** A caption without a colon may be a word of a line: "Account No. at Demo Bank 0000 0000 0001". */
const endsSurely = ({ colon, label }: LabelHit): boolean =>
  colon || label.target !== null;

const NOWHERE: Beside = { near: [], across: null };

/** Digits that are no whole number, before the place where one is found, may be its start: "0001" beside "00000002". */
const holdsPart = (text: string): boolean => digitsIn(text) > 1;

/** Finds the bank details that a label of a payment box asks for (#633, ADR 0113). */
export class PaymentBoxValues {
  constructor(
    private readonly labels: PaymentBoxLabels,
    private readonly places: PaymentBoxPlaces,
  ) {}

  /** What stands after a label. A number that no rule can read is given too, because then a person looks at it. */
  after(label: RulePiece, hit: LabelHit, key: BankDetailKey): FoundDetail[] {
    const found = this.find(label, hit, key);
    return found.length > 0 ? found : this.unreadable(label, hit, key);
  }

  /**
   * The value of a label: in its own piece, else beside it, else under it or in
   * the next block of the page. Both of the last two count when both hold one.
   */
  private find(
    label: RulePiece,
    hit: LabelHit,
    key: BankDetailKey,
  ): FoundDetail[] {
    const asked = isClear(hit) ? "clearly" : "maybe";
    const own = this.read(key, label, hit.to, asked, ({ value }) =>
      isClear(hit) || hit.opens || /[0-9]/.test(value) ? "sure" : "maybe",
    );
    const zone = this.labels.zone(label, hit.to, endsSurely);
    const { near, across } = zone.open ? this.places.beside(label) : NOWHERE;
    if (own.length > 0) return this.withMore(label, own, near);
    if (!zone.open) return [];
    let isLate = holdsPart(zone.text);
    const inTime = (found: FoundDetail[]): FoundDetail[] =>
      isLate ? found.map(asMaybe) : found;
    for (const [at, piece] of near.entries()) {
      const found = this.read(key, piece, 0, "clearly", atStartOr("maybe"));
      if (found.length > 0) {
        return this.withMore(label, inTime(found), near.slice(at + 1));
      }
      isLate ||= holdsPart(this.lineOf(piece).text);
    }
    const further = [this.places.below(label), across].flatMap((piece) => {
      if (piece === null) return [];
      const found = this.read(key, piece, 0, "clearly", atStartOr("unlikely"));
      const beside = piece === across ? this.places.beside(piece).near : [];
      return this.withMore(label, inTime(found), beside);
    });
    return further.length > 0
      ? further
      : this.inPieces(key, label, zone.text, asked);
  }

  /**
   * The details in a piece from a place on, up to the next label. When nothing
   * stands before a caption in the line, what stands after it may be meant.
   */
  private read(
    key: BankDetailKey,
    piece: RulePiece,
    from: number,
    asked: Asked,
    standingOf: StandingOf,
  ): FoundDetail[] {
    const readIn = (text: string): FoundDetail[] =>
      detailsIn(key, text, asked).map((one) => {
        const standing = standingOf(one, text);
        const found = { key: one.key, text: one.value, piece, standing };
        return one.sure ? found : asMaybe(found);
      });
    const found = readIn(this.labels.zone(piece, from).text);
    if (found.length > 0) return found;
    return readIn(this.labels.zone(piece, from, endsSurely).text).map(asMaybe);
  }

  /** A value, and what the pieces after it and the line under it add: a second one, or a longer reading of it. */
  private withMore(
    label: RulePiece,
    values: FoundDetail[],
    beside: readonly RulePiece[],
  ): FoundDetail[] {
    const last = values[values.length - 1];
    if (last === undefined) return [];
    const lines = beside.map((piece) => this.lineOf(piece));
    const under = this.places.under(label, last.piece);
    if (under !== null) lines.push(under);
    return [
      ...values,
      ...lines.flatMap(({ text, piece }) =>
        detailsAfter(last.key, last.text, text).map((one): FoundDetail => ({
          ...last,
          key: one.key,
          text: one.value,
          piece,
        })),
      ),
    ];
  }

  /** A number printed a few digits at a time, beside its label and on the line under it. */
  private inPieces(
    key: BankDetailKey,
    label: RulePiece,
    own: string,
    asked: Asked,
  ): FoundDetail[] {
    if (!saysNothing(own) && !/[0-9]/.test(own)) return [];
    const { near } = this.places.beside(label);
    const lines = near.map((piece) => this.lineOf(piece));
    const under = this.places.under(label, near[near.length - 1] ?? label);
    if (under !== null) lines.push(under);
    const text = [own, ...lines.map((line) => line.text)].join(" ");
    const piece = lines[0]?.piece ?? label;
    return detailsIn(key, text, asked).map((one) => ({
      key: one.key,
      text: one.value,
      piece,
      standing: isAtStart(text, one) ? "maybe" : "unlikely",
    }));
  }

  /**
   * A number that stands where the value belongs, in no shape of one. After
   * "A/C No. / IBAN" an account number is no such one for the IBAN, because it
   * is read as the other of the two. A SWIFT code can be letters only, so after
   * "SWIFT:" any word may be one that is misprinted, unless it says "none".
   */
  private unreadable(
    label: RulePiece,
    hit: LabelHit,
    key: BankDetailKey,
  ): FoundDetail[] {
    const zone = this.labels.zone(label, hit.to, endsSurely);
    if (!isClear(hit) && !(hit.opens && saysNothing(zone.text))) return [];
    const near = zone.open ? this.places.beside(label).near : [];
    const lines = [
      { text: zone.text, piece: label },
      ...near.map((piece) => this.lineOf(piece)),
    ];
    const joined = this.labels
      .in(label)
      .filter(({ to }) => to === hit.to)
      .map((one) => one.label.target);
    const keys = BANK_DETAIL_KEYS.filter((one) => joined.includes(one));
    const mayHold = (text: string): boolean =>
      holdsNumber(text) ||
      (key === "swiftCode" &&
        hit.colon &&
        !saysNothing(text) &&
        !saysNone(text));
    const line = lines.find(
      ({ text }) =>
        mayHold(text) && keys.every((one) => detailsIn(one, text).length === 0),
    );
    return line === undefined ? [] : [{ ...line, key, standing: "unlikely" }];
  }

  /** A piece up to the first label in it. */
  private lineOf(piece: RulePiece): Line {
    return { text: this.labels.zone(piece, 0).text, piece };
  }
}
