import { ACCOUNT_CURRENCIES } from "./payment-box-words.js";
import { hasShapeOf, type DetailText } from "./printed-details.js";
import { hasDigit, isWhole, piecesOf, type Group } from "./printed-groups.js";

// Finds account numbers and IBANs in the groups of a text (#633, ADR 0113).
// Where a number could end in two places, both readings are given, so that a
// person types it: a wrong one taken as printed would hold the payments of an
// innocent vendor.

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
    found.push({ key: "bankAccountNo", value, from: first.from, sure: true });
  };
  let run: Group[] = [];
  for (const printed of groups) {
    const { before } = printed;
    if (DATE.test(printed.text)) {
      keep(run);
      run = [];
      continue;
    }
    const group = { ...printed, text: numberOf(printed.text) };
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
    for (const value of new Set(ends.map((end) => end.value))) {
      found.push({ key: "iban", value, from, sure: true });
    }
    start = Math.max(...ends.map(({ next }) => next));
    at = start;
  }
  found.push(...accountsIn(groups.slice(start)));
  return found;
}
