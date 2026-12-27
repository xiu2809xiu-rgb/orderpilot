import { bankDetailCodeOf, type BankDetailKey } from "@orderpilot/shared";
import { ACCOUNT_CURRENCIES, NOT_SWIFT_CODES } from "./payment-box-words.js";

// Finds a bank detail inside a printed text by its shape (#633, ADR 0113). The
// text is what stands after a label, so a shape is enough: a number of six
// digits or more after "Account No.", a code of eight or eleven after "SWIFT".
// Where a number could end in two places, both readings are given, so that a
// person types it: a wrong one taken as printed would hold the payments of an
// innocent vendor.

/** One detail found in a text. */
export interface DetailText {
  readonly key: BankDetailKey;
  /** As printed, in capitals. */
  readonly value: string;
  /** Where it starts in the text. */
  readonly from: number;
}

/** Characters printed together ("0000", "001-234567-8", "DEMO"), and what stands before them. */
interface Group {
  readonly text: string;
  readonly from: number;
  /** Spaces and at most one dash; a line break inside a cell; or a bracket, a comma or another sign. */
  readonly before: "space" | "line" | "sign";
}

/** How a line break inside a cell reaches these rules: the reader puts it there. */
export const LINE_BREAK = " | ";

/** A detail starts in the first part of a text, or it is not looked at. */
const LAST_START = 160;
/** Room for the longest detail with its spaces, so that none is cut short by that limit. */
const LONGEST = 80;
const FEWEST_DIGITS = 6;

const DASH = /[\p{Pd}\u2212]/gu;
const GROUP = /[A-Za-z0-9]+(?:[./-][A-Za-z0-9]+)*/g;
const SPACE_BEFORE = /^\s*-?\s*$/;
const LINE_BEFORE = /^\s*\|\s*$/;
const INNER_SIGNS = /[./-]/g;
const DIGITS_ONLY = /^[0-9][0-9.-]*$/;
const IBAN_START = /^[A-Z]{2}[0-9]{2}/;

const hasDigit = (text: string): boolean => /[0-9]/.test(text);
const digitsIn = (text: string): number => text.replace(/[^0-9]/g, "").length;
/** Digits enough to be a whole account number. */
const isWhole = (text: string): boolean => digitsIn(text) >= FEWEST_DIGITS;
/** The same rule that judges what a person types. */
const hasShapeOf = (key: BankDetailKey, value: string): boolean =>
  bankDetailCodeOf(key, value) === null;

/** "0011223344/0055667788" is two accounts, and "0012/345678" is one. */
function partsOf(text: string): string[] {
  const parts = text.split("/");
  return parts.filter(isWhole).length > 1 ? parts : [text];
}

function groupsIn(text: string): Group[] {
  const looked = text.slice(0, LAST_START + LONGEST).replace(DASH, "-");
  const groups: Group[] = [];
  let end = 0;
  for (const found of looked.matchAll(GROUP)) {
    const between = looked.slice(end, found.index);
    end = found.index + found[0].length;
    let from = found.index;
    for (const [at, part] of partsOf(found[0]).entries()) {
      const before =
        at > 0
          ? "sign"
          : SPACE_BEFORE.test(between)
            ? "space"
            : LINE_BEFORE.test(between)
              ? "line"
              : "sign";
      groups.push({ text: part, from, before });
      from += part.length + 1;
    }
  }
  return groups;
}

/** "0011223344/USD", "USD-0011223344" and "USD0011223344" name one number and its currency. */
function withoutCurrency(text: string): string {
  let number = text.toUpperCase();
  const isCurrency = (code: string, next: string): boolean =>
    ACCOUNT_CURRENCIES.has(code) && !/[A-Z]/.test(next);
  if (isCurrency(number.slice(0, 3), number.slice(3, 4))) {
    number = number.slice(3);
  }
  if (isCurrency(number.slice(-3), number.slice(-4, -3))) {
    number = number.slice(0, -3);
  }
  return number.replace(/^[./-]+/, "").replace(/[./-]+$/, "");
}

/**
 * Account numbers: groups of digits one after another. A group with letters
 * ("123456 01X"), a single letter or a new line may belong to the number before
 * it or not, so both are given. Two whole numbers side by side are two.
 */
function accountsIn(groups: readonly Group[]): DetailText[] {
  const found: DetailText[] = [];
  const keep = (run: readonly Group[]): void => {
    const [first] = run;
    const value = run.map(({ text }) => text).join(" ");
    if (first === undefined || !isWhole(value)) return;
    if (!hasShapeOf("bankAccountNo", value)) return;
    found.push({ key: "bankAccountNo", value, from: first.from });
  };
  let run: Group[] = [];
  for (const printed of groups) {
    const { before } = printed;
    const group = { ...printed, text: withoutCurrency(printed.text) };
    const last = before === "sign" ? undefined : run[run.length - 1];
    const joins =
      last !== undefined &&
      !(isWhole(last.text) && isWhole(group.text)) &&
      (hasDigit(group.text) || group.text.length === 1);
    if (joins && before === "space" && DIGITS_ONLY.test(group.text)) {
      run.push(group);
      continue;
    }
    if (joins) keep([...run, group]);
    keep(run);
    // After a space, a group that was given both ways starts no number of its own.
    const starts = hasDigit(group.text) && !(joins && before === "space");
    run = starts ? [group] : [];
  }
  keep(run);
  return found;
}

/**
 * The IBAN that starts at a group: in one piece, or in fours with a shorter last
 * one. The bank's code stands second and may be letters only. Letters further
 * on are most often a word ("6702 EURO"), and a new line most often starts
 * something else, so the IBAN goes over them only when asked to.
 */
function ibanAt(
  groups: readonly Group[],
  at: number,
  goesOn: boolean,
): { value: string; next: number } | null {
  const textOf = (place: number): string | null => {
    const group = groups[place];
    if (group === undefined) return null;
    const text = group.text.replace(INNER_SIGNS, "").toUpperCase();
    if (place === at || group.before === "space") return text;
    return group.before === "line" && goesOn && hasDigit(text) ? text : null;
  };
  let value = textOf(at) ?? "";
  if (!IBAN_START.test(value)) return null;
  let next = at + 1;
  const inFours = value.length === 4;
  for (
    let text = textOf(next);
    inFours &&
    text?.length === 4 &&
    (goesOn || hasDigit(text) || next === at + 1);
    text = textOf(next)
  ) {
    value += text;
    next += 1;
  }
  const last = textOf(next);
  const ends = inFours
    ? last !== null && last.length < 4 && hasDigit(last)
    : last !== null && groups[next]?.before === "line";
  if (ends) {
    value += last ?? "";
    next += 1;
  }
  return hasShapeOf("iban", value) ? { value, next } : null;
}

/** The account numbers and the IBANs of a text, from left to right. */
function numbersIn(groups: readonly Group[]): DetailText[] {
  const found: DetailText[] = [];
  let start = 0;
  let at = 0;
  while (at < groups.length) {
    const ends = [false, true].flatMap(
      (goesOn) => ibanAt(groups, at, goesOn) ?? [],
    );
    if (ends.length === 0) {
      at += 1;
      continue;
    }
    found.push(...accountsIn(groups.slice(start, at)));
    const from = groups[at]?.from ?? 0;
    for (const value of new Set(ends.map((end) => end.value))) {
      found.push({ key: "iban", value, from });
    }
    start = Math.max(...ends.map(({ next }) => next));
    at = start;
  }
  found.push(...accountsIn(groups.slice(start)));
  return found;
}

const COUNTRIES = new Intl.DisplayNames(["en"], {
  type: "region",
  fallback: "none",
});
/** Where the parts of a SWIFT code end: the bank, the country, the place, the branch. */
const PART_ENDS: ReadonlySet<number> = new Set([4, 6, 8, 11]);

/**
 * Whether these pieces are one SWIFT code. Eight letters could also be a word
 * ("SWIFT TRANSFER", "SWIFT code: PROVIDED"), so letters only count where a code
 * was asked for, in capitals, with a real country in their fifth and sixth place.
 */
function isSwift(pieces: readonly string[], asked: boolean): boolean {
  const printed = pieces.join("");
  const code = printed.toUpperCase();
  let end = 0;
  const fits = pieces.every((piece) => PART_ENDS.has((end += piece.length)));
  if (!fits || !hasShapeOf("swiftCode", code)) return false;
  if (hasDigit(code)) return true;
  return (
    asked &&
    printed === code &&
    COUNTRIES.of(code.slice(4, 6)) !== undefined &&
    !NOT_SWIFT_CODES.has(code)
  );
}

/** A SWIFT code that is all a text says before a bracket or a comma, or one with a digit anywhere in it. */
function swiftsIn(groups: readonly Group[], asked: boolean): DetailText[] {
  const piecesOf = ({ text }: Group): string[] => text.split(INNER_SIGNS);
  const stop = groups.findIndex(
    ({ before }, at) => at > 0 && before !== "space",
  );
  const head = stop === -1 ? groups : groups.slice(0, stop);
  const pieces = head.flatMap(piecesOf);
  const [first] = head;
  if (first !== undefined && isSwift(pieces, asked)) {
    const code = pieces.join("").toUpperCase();
    // "DEMOSGSG DEM": the last three are a branch, or the next word.
    const unsure = pieces.length === 2 && pieces[0]?.length === 8;
    const values =
      unsure && !code.endsWith("XXX") ? [code, code.slice(0, 8)] : [code];
    return values.map((value) => ({
      key: "swiftCode",
      value,
      from: first.from,
    }));
  }
  return groups.flatMap((group) =>
    piecesOf(group)
      .filter((piece) => isSwift([piece], false))
      .map((piece) => ({
        key: "swiftCode" as const,
        value: piece.toUpperCase(),
        from: group.from,
      })),
  );
}

/**
 * The details a text holds after a label of this kind. An account label is
 * often followed by an IBAN, which is then found as what it is. `asked` says
 * that the label clearly wants a value, and is no word of a sentence.
 */
export function detailsIn(
  key: BankDetailKey,
  text: string,
  asked = true,
): DetailText[] {
  const groups = groupsIn(text);
  const found =
    key === "swiftCode"
      ? swiftsIn(groups, asked)
      : numbersIn(groups).filter(
          (one) => key === "bankAccountNo" || one.key === key,
        );
  return found.filter(({ from }) => from < LAST_START);
}

/**
 * The details of a line under a value, when the line starts with one: "SGD
 * 002-222222-2" does, and "1 Demo Road, Singapore 000001" does not.
 */
export function detailsAtStart(key: BankDetailKey, text: string): DetailText[] {
  const found = detailsIn(key, text, false);
  const lead = text.slice(0, found[0]?.from);
  return /[A-Za-z]{4}/.test(lead) ? [] : found;
}

/** Whether a line could be the rest of a number above it: it holds groups with digits, and no word. */
export function isRestOfNumber(text: string): boolean {
  const groups = groupsIn(text).filter(
    (group) => withoutCurrency(group.text) !== "",
  );
  return groups.length > 0 && groups.every((group) => hasDigit(group.text));
}

/** A text up to the first number in it that could be a bank detail, so that a name never shows one. */
export function beforeDetails(text: string): string {
  const groups = groupsIn(text);
  const starts = [...numbersIn(groups), ...swiftsIn(groups, false)].map(
    ({ from }) => from,
  );
  return text.slice(0, Math.min(text.length, ...starts));
}
