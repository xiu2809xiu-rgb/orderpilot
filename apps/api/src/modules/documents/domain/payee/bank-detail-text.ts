import type { BankDetailKey } from "@orderpilot/shared";
import {
  ACCOUNT_CURRENCIES,
  OTHER_NUMBERS,
  withInitialsJoined,
} from "./payment-box-words.js";
import { hasShapeOf, type Asked, type DetailText } from "./printed-details.js";
import {
  LAST_START,
  digitsIn,
  groupsIn,
  hasDigit,
  piecesOf,
} from "./printed-groups.js";
import { numberOf, numbersIn } from "./printed-numbers.js";
import { isSwift, swiftsIn } from "./printed-swift-codes.js";

// Finds a bank detail inside a printed text by its shape (#633, ADR 0113). The
// text is what stands after a label, so a shape is enough: a number of six
// digits or more after "Account No.", a code of eight or eleven after "SWIFT".

/** How a spreadsheet writes a long number: rounded, so that its last digits are lost, or as an amount. */
const AS_QUANTITY =
  /^[\s:]*(?:[0-9](?:[.,][0-9]+)?E\+?[0-9]{1,2}|[0-9]{1,3}(?:,[0-9]{3}){2,}(?:\.[0-9]+)?)\s*$/i;

/**
 * The details a text holds after a label of this kind. An account label is
 * often followed by an IBAN, which is then found as what it is.
 */
export function detailsIn(
  key: BankDetailKey,
  text: string,
  asked: Asked = "clearly",
): DetailText[] {
  if (key === "bankAccountNo" && AS_QUANTITY.test(text)) {
    return [{ key, value: text.trim(), from: 0, sure: false }];
  }
  const groups = groupsIn(text);
  const found =
    key === "swiftCode"
      ? swiftsIn(text, groups, asked)
      : numbersIn(groups).filter(
          (one) => key === "bankAccountNo" || one.key === key,
        );
  return found.filter(({ from }) => from < LAST_START);
}

/** Beside a currency, these may stand before a number and say nothing else of it. */
const NUMBER_WORDS: ReadonlySet<string> = new Set([
  ...["ac", "acc", "account", "acct", "and", "no", "nos", "or"],
]);
const SHORT_NAME = /^[A-Z]{2,6}$/;

/**
 * Whether a text starts with the detail found in it: "SGD 002-222222-2" does,
 * and so does "DEMO 002-222222-2" with a bank's short name. "Reg. No.: 0000001",
 * "TRN 000000000000001" and "1 Demo Road, Singapore 000001" say something else.
 */
export function isAtStart(text: string, { from }: DetailText): boolean {
  const before = text.slice(0, from).replace(/\([^()]*\)/g, " ");
  const lead = withInitialsJoined(before);
  const others = (lead.match(/\p{L}{2,}/gu) ?? []).filter(
    (word) =>
      !ACCOUNT_CURRENCIES.has(word.toUpperCase()) &&
      !NUMBER_WORDS.has(word.toLowerCase()),
  );
  const [only] = others;
  if (only === undefined) return true;
  return (
    others.length === 1 &&
    SHORT_NAME.test(only) &&
    !OTHER_NUMBERS.has(only.toLowerCase()) &&
    !lead.includes(":")
  );
}

/**
 * What a line beside or under a value adds to it: the details it starts with,
 * or a longer reading of the value when the line could be the rest of it. That
 * one holds groups with digits and no word, and is no SWIFT code.
 */
export function detailsAfter(
  key: BankDetailKey,
  value: string,
  line: string,
): DetailText[] {
  const found = detailsIn(key, line, "no");
  const [first] = found;
  if (first !== undefined && isAtStart(line, first)) return found;
  const groups = groupsIn(line).filter(({ text }) => numberOf(text) !== "");
  const isRest =
    groups.length > 0 &&
    groups.every(
      (group) => hasDigit(group.text) && !isSwift(piecesOf(group), false),
    );
  const longer = `${value} ${line.trim()}`;
  return isRest && hasShapeOf(key, longer)
    ? [{ key, value: longer, from: 0, sure: true }]
    : [];
}

/** Whether a text prints a number of some length, readable or not. */
export const holdsNumber = (text: string): boolean => digitsIn(text) >= 4;

/** A text up to the first number in it that could be a bank detail or a telephone number, so that a name never shows one. */
export function beforeDetails(text: string): string {
  const groups = groupsIn(text);
  const starts = [...numbersIn(groups), ...swiftsIn(text, groups, "no")].map(
    ({ from }) => from,
  );
  const plus = text.search(/\+\s?[0-9]/);
  if (plus !== -1) starts.push(plus);
  return text.slice(0, Math.min(text.length, ...starts));
}
