import { BANK_DETAIL_KEYS } from "@orderpilot/shared";
import { wordsOf, type RulePiece } from "../extraction/po-rule-pieces.js";
import {
  saysOutOfUse,
  type LabelHit,
  type PaymentBoxLabels,
} from "./payment-box-labels.js";
import { saysNothing, type PaymentBoxPlaces } from "./payment-box-places.js";
import type { FoundDetail } from "./payment-box-values.js";
import {
  ACCOUNT_CURRENCIES,
  BETWEEN,
  OTHER_NUMBERS,
  OTHER_OWNERS,
  withInitialsJoined,
} from "./payment-box-words.js";
import { LINE_BREAK, digitsIn, groupsIn } from "./printed-groups.js";
import { numbersIn } from "./printed-numbers.js";

/** Shorter numbers in a sentence are most often a postcode or a part of an address. */
const FEWEST_DIGITS = 8;
const DIGITS_ONLY = /^[0-9][0-9 ./-]*$/;
/** "20261227" */
const DAY = /^(?:19|20)[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])$/;
const MOST_LINES = 20;
/** How many of the last words of a piece can lead over to a number in the next one. */
const LEADS_OVER = 4;

const ACCOUNT_WORDS: ReadonlySet<string> = new Set([
  ...["account", "accounts", "acct", "acc", "ac", "iban"],
]);
/** A line with one of these is about paying. */
const PAYING: ReadonlySet<string> = new Set([
  ...ACCOUNT_WORDS,
  ...["pay", "payable", "paid", "payment", "payments", "payee"],
  ...["remit", "remittance", "remittances", "transfer", "transfers", "wire"],
  ...["credit", "credited", "bank", "banking", "beneficiary"],
]);
/** Whose account is not the payee's: the buyer's, a courier's, or one of a bank in between. */
const OTHERS: ReadonlySet<string> = new Set([...OTHER_OWNERS, ...BETWEEN]);
/** Words between the name of a number and the number: "order no.", "changed to". */
const FILLERS: ReadonlySet<string> = new Set([
  ...["no", "nos", "number", "numbers", "num", "nbr", "nr", "#"],
  ...["is", "are", "to", "of", "in", "into", "with", "the", "our", "new"],
]);

/** "A/C 0000 0000 0001 is closed. Use 0000 0000 0002": the closed one is not the only one named. */
const NAMES_NEW = /\b(?:new|now|use|instead|changed|replaced by)\b/i;

/** The words of a text, with "Buyer's" as "buyer". */
const wordsIn = (text: string): string[] =>
  wordsOf(withInitialsJoined(text)).flatMap(({ w }) => (w === "s" ? [] : [w]));

/** The words that lead over to a number in a piece of its own. A bank's name says nothing of it. */
const wordsAtEndOf = (pieces: readonly RulePiece[]): string[] =>
  pieces
    .flatMap(({ text }) => wordsIn(text).slice(-LEADS_OVER))
    .filter((word) => word !== "bank");

const isAboutPaying = (words: readonly string[]): boolean =>
  words.some((word) => PAYING.has(word));

/** Whether the words before a number name it as something else than the payee's account. */
function namesAnother(words: readonly string[]): boolean {
  let end = words.length;
  let isAmount = false;
  while (end > 0) {
    const word = words[end - 1] ?? "";
    const isCurrency = ACCOUNT_CURRENCIES.has(word.toUpperCase());
    if (!isCurrency && !FILLERS.has(word)) break;
    isAmount ||= isCurrency;
    end -= 1;
  }
  const last = words[end - 1] ?? "";
  if (OTHER_NUMBERS.has(last) || OTHERS.has(last)) return true;
  if (isAmount && !ACCOUNT_WORDS.has(last)) return true;
  // "Your account with us", "the customer's account".
  return words.some(
    (word, at) =>
      ACCOUNT_WORDS.has(word) &&
      [words[at - 1], words[at - 2]].some((one) => OTHERS.has(one ?? "")),
  );
}

/**
 * Accounts that a paper names in a sentence, without a label that asks for one:
 * "Please remit to 0000 0000 0002", "Our account has changed to ...". None of
 * them is taken as printed. Each says that there may be another account than the
 * labelled one, so that a person looks (#633, ADR 0113).
 */
export class PaymentBoxSentences {
  constructor(
    private readonly labels: PaymentBoxLabels,
    private readonly places: PaymentBoxPlaces,
  ) {}

  in(piece: RulePiece): FoundDetail[] {
    if (digitsIn(piece.text) < FEWEST_DIGITS) return [];
    let start = 0;
    return piece.text
      .split(LINE_BREAK)
      .slice(0, MOST_LINES)
      .flatMap((line) => {
        const found = this.inLine(piece, line, start);
        start += line.length + LINE_BREAK.length;
        return found;
      });
  }

  private inLine(piece: RulePiece, line: string, start: number): FoundDetail[] {
    const isOld = saysOutOfUse(line) && !NAMES_NEW.test(line);
    const standing = isOld ? "unlikely" : "maybe";
    return numbersIn(groupsIn(line)).flatMap(({ key, value, from }) => {
      const isAccount =
        key === "iban" ||
        (digitsIn(value) >= FEWEST_DIGITS &&
          DIGITS_ONLY.test(value) &&
          !DAY.test(value));
      if (!isAccount) return [];
      const own = wordsIn(line.slice(0, from));
      const leading = own.length > 0 ? [] : this.places.before(piece);
      const isLabelled =
        this.isLabelled(piece, start + from) ||
        leading.some((other) => this.isLabelled(other, other.text.length));
      if (isLabelled) return [];
      const before = own.length > 0 ? own : wordsAtEndOf(leading);
      const all = own.length > 0 ? wordsIn(line) : before;
      if (!isAboutPaying(all) || namesAnother(before)) return [];
      return [{ key, text: value, piece, standing }];
    });
  }

  /** Whether a bank detail's own label stands right before a place, so that its rules judge what stands there. */
  private isLabelled(piece: RulePiece, at: number): boolean {
    const isRightBefore = ({ to, label }: LabelHit): boolean =>
      BANK_DETAIL_KEYS.some((key) => key === label.target) &&
      to <= at &&
      saysNothing(piece.text.slice(to, at));
    return this.labels.in(piece).some(isRightBefore);
  }
}
