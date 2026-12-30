// The groups of characters that bank details are printed in (#633, ADR 0113).

/** Characters printed together ("0000", "001-234567-8", "DEMO"), and what stands before them. */
export interface Group {
  readonly text: string;
  readonly from: number;
  /** Spaces and at most one dash; a line break inside a cell; or a bracket, a comma or another sign. */
  readonly before: "space" | "line" | "sign";
}

/** How a line break inside a cell reaches these rules: the reader puts it there. */
export const LINE_BREAK = " | ";

/** A detail starts in the first part of a text, or it is not looked at. */
export const LAST_START = 160;
/** Room for the longest detail with its spaces, so that none is cut short by that limit. */
const LONGEST = 80;
const FEWEST_DIGITS = 6;

const DASH = /[\p{Pd}\u2212]/gu;
const GROUP = /[A-Za-z0-9]+(?:[./-][A-Za-z0-9]+)*/g;
const SPACE_BEFORE = /^\s*-?\s*$/;
const LINE_BEFORE = /^\s*\|\s*$/;
const INNER_SIGNS = /[./-]/g;
/** "+65 0000 0000" is a telephone number. */
const PHONE = /\+[0-9][0-9 ().-]{6,}/g;

export const hasDigit = (text: string): boolean => /[0-9]/.test(text);
export const digitsIn = (text: string): number =>
  text.replace(/[^0-9]/g, "").length;
/** Digits enough to be a whole account number. */
export const isWhole = (text: string): boolean =>
  digitsIn(text) >= FEWEST_DIGITS;

/** "0011223344/0055667788" is two accounts, and "0012/345678" is one. */
function partsOf(text: string): string[] {
  const parts = text.split("/");
  return parts.filter(isWhole).length > 1 ? parts : [text];
}

export function groupsIn(text: string): Group[] {
  const looked = text
    .slice(0, LAST_START + LONGEST)
    .replace(DASH, "-")
    .replace(PHONE, (phone) => ",".repeat(phone.length));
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

/** The parts of a group between its inner signs. */
export const piecesOf = ({ text }: Group): string[] => text.split(INNER_SIGNS);
