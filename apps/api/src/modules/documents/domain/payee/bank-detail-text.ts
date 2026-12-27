import type { BankDetailKey } from "@orderpilot/shared";

// Finds a bank detail inside a printed text by its shape (#633, ADR 0113). The
// text is what stands after a label, so a shape is enough: a number of six
// digits or more after "Account No.", a code of eight or eleven after "SWIFT".
// What cannot be told apart is left out, and a person types it.

/** One detail found in a text, in capitals and without its separators. */
export interface DetailText {
  readonly key: BankDetailKey;
  readonly value: string;
}

/** More than any detail with the words around it: the rest of a long text is not looked at. */
const LONGEST_LOOKED_AT = 160;
const FEWEST_DIGITS = 6;
const IBAN = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{8,30}$/;
const SWIFT = /^[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/;
/** Room for a SWIFT code printed in groups ("DEMO ZZ 00 XXX"). */
const GROUPED_SWIFT_MAX = 16;

const hasDigit = (text: string): boolean => /[0-9]/.test(text);
const digitsIn = (text: string): number => text.replace(/[^0-9]/g, "").length;
const bare = (token: string): string =>
  token.replace(/^[^A-Z0-9]+/, "").replace(/[^A-Z0-9]+$/, "");

/** An IBAN in one piece, or in groups of four with a shorter last one. */
function ibansIn(text: string): string[] {
  const tokens = text
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((token) => token !== "");
  const found: string[] = [];
  for (let at = 0; at < tokens.length; at += 1) {
    let joined = tokens[at] ?? "";
    if (!/^[A-Z]{2}[0-9]{2}/.test(joined)) continue;
    let next = at + 1;
    if (joined.length === 4) {
      while (tokens[next]?.length === 4) {
        joined += tokens[next] ?? "";
        next += 1;
      }
      // "... 9268 19 USD": the last group is short and has a digit, a currency has none.
      const last = tokens[next] ?? "";
      if (last.length < 4 && hasDigit(last)) {
        joined += last;
        next += 1;
      }
    }
    if (!IBAN.test(joined)) continue;
    found.push(joined);
    at = next - 1;
  }
  return found;
}

/** Runs of groups that each hold a digit: "0000 0000 0001", "000-000001-0". A bracket, a comma or a colon ends one. */
function accountsIn(text: string): string[] {
  const found: string[] = [];
  let run: string[] = [];
  const close = () => {
    const joined = run.join(" ");
    if (digitsIn(joined) >= FEWEST_DIGITS) found.push(joined);
    run = [];
  };
  for (const token of text.toUpperCase().split(/\s+/)) {
    if (/^[(,:;|]/.test(token)) close();
    const group = bare(token);
    if (hasDigit(group) && /^[A-Z0-9./-]+$/.test(group)) run.push(group);
    else close();
    if (/[),:;|]$/.test(token)) close();
  }
  close();
  return found;
}

/**
 * A code of eight or eleven characters. A word in small letters counts only
 * with a digit in it: "SWIFT code provided on request" names none.
 */
function swiftsIn(text: string): string[] {
  const found = text
    .split(/[^A-Za-z0-9]+/)
    .filter((token) => token === token.toUpperCase() || hasDigit(token))
    .map((token) => token.toUpperCase())
    .filter((token) => SWIFT.test(token));
  if (found.length > 0 || text.trim().length > GROUPED_SWIFT_MAX) return found;
  const grouped = text.replace(/[\s.-]/g, "");
  return grouped === grouped.toUpperCase() && SWIFT.test(grouped)
    ? [grouped]
    : [];
}

/**
 * The details a text holds after a label of this kind. An account label is
 * often followed by an IBAN, which is then found as what it is.
 */
export function detailsIn(key: BankDetailKey, text: string): DetailText[] {
  const looked = text.slice(0, LONGEST_LOOKED_AT);
  const of =
    (found: BankDetailKey) =>
    (value: string): DetailText => ({ key: found, value });
  if (key === "swiftCode") return swiftsIn(looked).map(of("swiftCode"));
  const ibans = ibansIn(looked).map(of("iban"));
  if (key === "iban" || ibans.length > 0) return ibans;
  return accountsIn(looked).map(of("bankAccountNo"));
}
