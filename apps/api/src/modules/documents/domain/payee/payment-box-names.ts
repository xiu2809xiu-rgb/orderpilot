import { BANK_DETAIL_KEYS } from "@orderpilot/shared";
import type { RulePiece } from "../extraction/po-rule-pieces.js";
import { endsLikeCompany } from "../extraction/rule-parties.js";
import { detailsIn } from "./bank-detail-text.js";
import { LOOKS_FOR_NAME, nameIn } from "./payee-name.js";
import type {
  LabelHit,
  LabelZone,
  PaymentBoxLabels,
} from "./payment-box-labels.js";
import type { Line, PaymentBoxPlaces } from "./payment-box-places.js";

/** A capital, a digit, or a letter of a script that has no capitals. */
const STARTS_NAME = /^[\p{Lu}\p{Lt}\p{Lo}\p{N}]/u;
/** An address, or another label and its value, where a name was looked for: "Room 0101, Demo Tower", "Date: ...". */
const NO_NAME =
  /^\s*(?:(?:room|rm|unit|floor|flat|level|block|blk|suite|no|p\.?\s?o\.?\s?box)\b|[^\s:]{1,20}\s?:)/i;

/** Finds the name that a label of a payment box asks for (#633, ADR 0113). */
export class PaymentBoxNames {
  constructor(
    private readonly labels: PaymentBoxLabels,
    private readonly places: PaymentBoxPlaces,
  ) {}

  /**
   * The name after a label: in its own piece, else beside it, under it or in the
   * next block of the page, and of these rather one that ends like a company.
   * The words of a label stand in sentences and in longer labels too ("The
   * beneficiary bears no charges", "Beneficiary country"), so without a colon
   * one counts only at the start of its piece, before a company's name.
   */
  after(piece: RulePiece, hit: LabelHit): Line | null {
    if (!hit.colon && !hit.opens) return null;
    const zone = this.zone(piece, hit.to);
    const here = nameIn(zone.text);
    if (here !== null) {
      const isCompany =
        STARTS_NAME.test(here) &&
        endsLikeCompany(here) &&
        !zone.text.includes(":");
      return hit.colon || isCompany ? { text: here, piece } : null;
    }
    const isLonger = !hit.colon && /\p{Script=Latin}/u.test(zone.text);
    if (!zone.open || isLonger) return null;
    const { near, across } = this.places.beside(piece);
    const names = [...near, this.places.below(piece), across].flatMap(
      (other): Line[] => {
        if (other === null || NO_NAME.test(other.text)) return [];
        const text = nameIn(this.zone(other, 0).text);
        return text === null ? [] : [{ text, piece: other }];
      },
    );
    return names.find(({ text }) => endsLikeCompany(text)) ?? names[0] ?? null;
  }

  /**
   * A name can hold words that are labels elsewhere ("Demo Bank Supplies",
   * "Swift Components"), so only these end one: a label with a colon, a label of
   * several words that names something, and a bank detail's before its value.
   * No name goes as far as the ones after the first part of a text.
   */
  private zone(piece: RulePiece, from: number): LabelZone {
    return this.labels.zone(piece, from, ({ label, colon, from: at, to }) => {
      const { target, words } = label;
      if (colon || at - from > LOOKS_FOR_NAME) return true;
      if (target === null) return false;
      if (words.length > 1) return true;
      const key = BANK_DETAIL_KEYS.find((one) => one === target);
      const after = piece.text.slice(to);
      return (
        key !== undefined &&
        detailsIn(key, after, "maybe").some(({ sure }) => sure)
      );
    });
  }
}
