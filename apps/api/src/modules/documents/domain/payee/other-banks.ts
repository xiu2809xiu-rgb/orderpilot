import { wordsOf, type RulePiece } from "../extraction/po-rule-pieces.js";
import type { LabelHit, PaymentBoxLabels } from "./payment-box-labels.js";
import {
  SAME_COLUMN,
  saysNothing,
  type PaymentBoxPlaces,
} from "./payment-box-places.js";

/** Where the details of one bank start: the payee's, or one that the money passes through. */
interface Heading {
  readonly page: number;
  /** Its place in the order of the document. */
  readonly at: number;
  readonly isOtherBank: boolean;
}

/** "Intermediary bank: N/A" says that there is none. */
const SAYS_NONE =
  /^[\s:]*(?:\p{Pd}+|n\.?\s?\/?\s?a|nil|none|not\s+\p{L}+)[\s.]*$/iu;
/** "Intermediary bank charges are for the buyer" is no heading. */
const COSTS: ReadonlySet<string> = new Set([
  ...["charge", "charges", "commission", "commissions", "cost", "costs"],
  ...["expenses", "fee", "fees"],
]);
/** "Bank details" after another bank's comes back to the payee. */
const BOX_ENDS: ReadonlySet<string> = new Set([
  ...["details", "information", "instructions"],
]);

/** Knows which bank's details a piece is in, while a document is read from top to bottom (#633, ADR 0113). */
export class OtherBanks {
  /** The last heading at each left edge, in percent of the page. */
  private readonly headings = new Map<number, Heading>();

  constructor(
    private readonly labels: PaymentBoxLabels,
    private readonly places: PaymentBoxPlaces,
  ) {}

  /** Takes the next label of the document, and remembers it when a bank's details start there. */
  watch(piece: RulePiece, hit: LabelHit): void {
    if (!hit.colon && !hit.opens) return;
    const { target, words } = hit.label;
    const isOtherBank = target === "otherBank";
    const isPayees =
      target === "payee" ||
      words[0] === "beneficiary" ||
      (target === null && BOX_ENDS.has(words[words.length - 1] ?? ""));
    if (!isPayees && !(isOtherBank && this.startsAt(piece, hit))) return;
    this.headings.set(piece.x, {
      page: piece.page,
      at: piece.order,
      isOtherBank,
    });
  }

  /**
   * Whether a piece stands under "Intermediary bank". The last heading in its own
   * column says so, because the payee's may stand beside it, and else the last
   * one to its left.
   */
  hold(piece: RulePiece): boolean {
    const isInColumn = (x: number): boolean =>
      Math.abs(x - piece.x) <= SAME_COLUMN;
    const [heading] = [...this.headings]
      .filter(
        ([x, { page }]) =>
          page === piece.page && (x <= piece.x || isInColumn(x)),
      )
      .sort(
        ([x, a], [y, b]) =>
          Number(isInColumn(y)) - Number(isInColumn(x)) || b.at - a.at,
      );
    return heading?.[1].isOtherBank ?? false;
  }

  /** Not where the paper says that there is no such bank, and not in a sentence. */
  private startsAt(piece: RulePiece, hit: LabelHit): boolean {
    const own = this.labels.zone(piece, hit.to).text;
    if (saysNothing(own)) {
      const [beside] = this.places.beside(piece).near;
      return !SAYS_NONE.test(own) && !SAYS_NONE.test(beside?.text ?? "");
    }
    if (SAYS_NONE.test(own)) return false;
    const next = wordsOf(own).find(({ w }) => w.length > 1);
    const isSentence =
      next !== undefined &&
      (COSTS.has(next.w) || /^\p{Ll}/u.test(own.slice(next.start)));
    return hit.colon || !isSentence;
  }
}
