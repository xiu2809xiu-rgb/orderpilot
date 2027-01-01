import { withoutWords } from "./own-words.js";

/** Why a text was refused. The refused text itself is never kept. */
export type ContentRefusal = "bank-detail" | "link" | "amount";

/** Who wrote the text: an AI text is held to more, because a PO line can carry an injected instruction (ADR 0100). */
export type ContentSource = "PERSON" | "AI";

const NEAR_CHARACTERS = 60;

// An IBAN is two letters, two digits, then groups of letters and digits, in
// groups of four with spaces or none. Tested in capitals, so a lower-case one
// is caught too. Literal patterns, never built from a string.
const IBAN_LIKE = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{1,4}){3,8}\b/g;
/** Real IBANs run 15 to 34 characters and are mostly digits; a product name that chops into groups is not. */
const IBAN_LENGTHS = { min: 15, max: 34 } as const;
const IBAN_MIN_DIGITS = 9;
const LONG_DIGIT_RUN = /\d(?:[ -]?\d){8,}/g;
const BANK_WORD = /bank|account|iban|swift/i;
const NUMBER_ONLY = /^[\d ./-]+$/;

// A currency sign, code or word next to a figure, either way round, with up to
// three marks between them that a price is written with (a space, a colon, a
// dot, "/-"). The codes are those of the markets Spectra sells to (ADR 0104)
// and the words are what a model writes for them. A code needs no letter on
// its left, so a word that ends in one ("amateur 5") is not money, while a
// code glued to its figure ("USD1200") still is; the words need a word edge.
// Literal patterns with no nesting, so they cannot backtrack badly.
const AMOUNT_BEFORE =
  /(?:(?<![a-z])(?:usd|sgd|inr|aed|eur|gbp|myr|idr|vnd|lkr|bdt|pkr|npr|mvr|rs)|us\$|s\$|[$\u20ac\u00a3\u20b9\u00a5\u0e3f]|\b(?:dollars?|rupees?|dirhams?|dong|rupiah|ringgit|taka|euros?|pounds?|yen|baht))[\s:./-]{0,3}\d/i;
const AMOUNT_AFTER =
  /\d[\s:./-]{0,3}(?:(?:usd|sgd|inr|aed|eur|gbp|myr|idr|vnd|lkr|bdt|pkr|npr|mvr|rs)(?![a-z])|(?:dollars?|rupees?|dirhams?|dong|rupiah|ringgit|taka|euros?|pounds?|yen|baht|us dollars?)\b)/i;

/**
 * A lint on the text of a draft, and not a data-loss control (ADR 0104). It
 * refuses what must never travel in a message a person has not weighed:
 * bank details, which go only on the generated PI under area 4's change
 * control, for every text; and, for a text the AI wrote, any link and any
 * amount. It looks at the text and returns a reason, so a caller never has
 * to hold the refused text to explain itself.
 */
export class DraftContentGuard {
  /**
   * `own` are the numbers and names of the order the text is about. They are
   * not looked at: beside an "Acer Swift" the twelve digits of our order number
   * would pass for a bank detail, and an "RS-232 adapter" for an amount.
   */
  check(
    text: string,
    source: ContentSource,
    own: readonly string[] = [],
  ): ContentRefusal | null {
    const written = withoutWords(
      text,
      own.filter((word) => this.isHarmless(word)),
    );
    if (this.holdsBankDetail(written)) return "bank-detail";
    if (source === "AI") {
      if (this.holdsLink(text)) return "link";
      if (this.holdsAmount(written)) return "amount";
    }
    return null;
  }

  /**
   * Not a name that carries a bank detail itself, and not a short number: a PO
   * number of four digits can also be a part of somebody's account number.
   */
  private isHarmless(word: string): boolean {
    const isShortNumber =
      NUMBER_ONLY.test(word) && word.search(LONG_DIGIT_RUN) < 0;
    return !isShortNumber && !this.holdsBankDetail(word);
  }

  private holdsBankDetail(text: string): boolean {
    if (this.holdsIban(text)) return true;
    for (const run of text.matchAll(LONG_DIGIT_RUN)) {
      const start = Math.max(0, run.index - NEAR_CHARACTERS);
      const end = run.index + run[0].length + NEAR_CHARACTERS;
      if (BANK_WORD.test(text.slice(start, end))) return true;
    }
    return false;
  }

  private holdsIban(text: string): boolean {
    for (const found of text.toUpperCase().matchAll(IBAN_LIKE)) {
      const compact = found[0].replaceAll(" ", "");
      let digits = 0;
      for (let i = 0; i < compact.length; i += 1) {
        const code = compact.charCodeAt(i);
        if (code >= 48 && code <= 57) digits += 1;
      }
      if (
        compact.length >= IBAN_LENGTHS.min &&
        compact.length <= IBAN_LENGTHS.max &&
        digits >= IBAN_MIN_DIGITS
      ) {
        return true;
      }
    }
    return false;
  }

  private holdsLink(text: string): boolean {
    const lower = text.toLowerCase();
    return (
      lower.includes("http") || lower.includes("www.") || lower.includes("://")
    );
  }

  private holdsAmount(text: string): boolean {
    return AMOUNT_BEFORE.test(text) || AMOUNT_AFTER.test(text);
  }
}
