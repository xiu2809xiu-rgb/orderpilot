import { ACCOUNT_CURRENCIES } from "./payment-box-words.js";
import { hasShapeOf, type DetailText } from "./printed-details.js";
import {
  digitsIn,
  hasDigit,
  isWhole,
  piecesOf,
  type Group,
} from "./printed-groups.js";
import { isSwift } from "./printed-swift-codes.js";

// Finds account numbers and IBANs in the groups of a text (#633, ADR 0113).
// Where a number could end in two places, both readings are given, and one that
// may be cut short is not sure, so that a person types it: a wrong one taken as
// printed would hold the payments of an innocent vendor.

const DIGITS_ONLY = /^[0-9][0-9.-]*$/;
const IBAN_START = /^[A-Z]{2}[0-9]{2}/;
const DATE =
  /^(?:(?:19|20)[0-9]{2}([./-])[0-9]{1,2}\1[0-9]{1,2}|[0-9]{1,2}([./-])[0-9]{1,2}\2(?:19|20)[0-9]{2})$/;
/** A cell that was a number once: "000123456.00". */
const DECIMALS = /^([0-9]{6,})\.0{1,2}$/;

/** "0011223344/USD", "USD-0011223344" and "USD0011223344" name one number and its currency. */
export function numberOf(text: string): string {
  let number = text.toUpperCase();
  const isCurrency = (code: string, next: string): boolean =>
    ACCOUNT_CURRENCIES.has(code) && !/[A-Z]/.test(next);
  if (isCurrency(number.slice(0, 3), number.slice(3, 4))) {
    number = number.slice(3);
  }
  if (isCurrency(number.slice(-3), number.slice(-4, -3))) {
    number = number.slice(0, -3);
  }
  return number
    .replace(/^[./-]+/, "")
    .replace(/[./-]+$/, "")
    .replace(DECIMALS, "$1");
}

/** Digits too few for a number of their own, which may be a part of the one beside them. */
const isPart = (group: Group | undefined): boolean =>
  group !== undefined &&
  !DATE.test(group.text) &&
  !isWhole(group.text) &&
  digitsIn(group.text) > 1;

/**
 * Account numbers: groups of digits one after another. A group with letters
 * ("123456 01X"), a single letter or a new line may belong to the number before
 * it or not, so both are given. Two whole numbers side by side are two. With a
 * few digits right beside it and only a sign between ("(001) 00000000"), a
 * number may be cut short, so it is not sure.
 */
function accountsIn(groups: readonly Group[]): DetailText[] {
  const found: DetailText[] = [];
  const keep = (run: readonly (Group & { at: number })[]): void => {
    const [first] = run;
    const last = run[run.length - 1];
    const value = run.map(({ text }) => text).join(" ");
    if (first === undefined || last === undefined || !isWhole(value)) return;
    if (!hasShapeOf("bankAccountNo", value)) return;
    const after = groups[last.at + 1];
    const isCut =
      (first.before === "sign" && isPart(groups[first.at - 1])) ||
      (after?.before === "sign" && isPart(after));
    found.push({
      key: "bankAccountNo",
      value,
      from: first.from,
      sure: !isCut,
    });
  };
  let run: (Group & { at: number })[] = [];
  for (const [at, printed] of groups.entries()) {
    const { before } = printed;
    if (DATE.test(printed.text)) {
      keep(run);
      run = [];
      continue;
    }
    const group = { ...printed, at, text: numberOf(printed.text) };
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
    const text = piecesOf(group).join("").toUpperCase();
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

/** Digits right after an IBAN say that it goes on: "ZZ00 DEMO 0000 0000000001" is not in fours. */
const goesOnAfter = (group: Group | undefined): boolean =>
  group?.before === "space" &&
  hasDigit(group.text) &&
  !isSwift(piecesOf(group), false);

/** The account numbers and the IBANs of a text, from left to right. */
export function numbersIn(groups: readonly Group[]): DetailText[] {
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
    for (const [value, next] of new Map(
      ends.map((end) => [end.value, end.next]),
    )) {
      found.push({
        key: "iban",
        value,
        from,
        sure: !goesOnAfter(groups[next]),
      });
    }
    start = Math.max(...ends.map(({ next }) => next));
    while (goesOnAfter(groups[start])) start += 1;
    at = start;
  }
  found.push(...accountsIn(groups.slice(start)));
  return found;
}
