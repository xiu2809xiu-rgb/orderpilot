import { COMPANY_ENDINGS } from "../extraction/po-rule-words.js";
import { NOT_SWIFT_CODES } from "./payment-box-words.js";
import { hasShapeOf, type Asked, type DetailText } from "./printed-details.js";
import { hasDigit, piecesOf, type Group } from "./printed-groups.js";

// Finds SWIFT codes in the groups of a text (#633, ADR 0113).

const COUNTRIES = new Intl.DisplayNames(["en"], {
  type: "region",
  fallback: "none",
});
/** Where the parts of a SWIFT code end: the bank, the country, the place, the branch. */
const PART_ENDS: ReadonlySet<number> = new Set([4, 6, 8, 11]);

/**
 * Whether these pieces are one SWIFT code. Eight letters could also be a word
 * ("SWIFT TRANSFER", "SWIFT code: PROVIDED") or a bank's name, so letters only
 * count where a code was asked for, in capitals, with a real country in their
 * fifth and sixth place.
 */
export function isSwift(pieces: readonly string[], asked: boolean): boolean {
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
    !code.endsWith("BANK") &&
    !NOT_SWIFT_CODES.has(code)
  );
}

/**
 * The SWIFT codes of a text. The first is all it says before a bracket or a
 * comma, one with a digit anywhere in it, or the first word of a text that goes
 * on ("DEMOSGSG Demo Bank"). Every other one is given too, because two codes are
 * never chosen between. One of letters behind other words may be a word itself
 * ("Demo Bank DEMOSGSG"), so it is not sure.
 */
export function swiftsIn(
  text: string,
  groups: readonly Group[],
  asked: Asked,
): DetailText[] {
  const swift = (value: string, from: number, sure = true): DetailText => ({
    key: "swiftCode",
    value: value.toUpperCase(),
    from,
    sure,
  });
  const codesIn = (some: readonly Group[], letters: boolean): DetailText[] =>
    some.flatMap((group) =>
      piecesOf(group)
        .filter((piece) => isSwift([piece], letters))
        .map((piece) => swift(piece, group.from, hasDigit(piece))),
    );
  // "The SWIFT code is DEMOSGSG."
  const texts =
    groups[0]?.text.toLowerCase() === "is" ? groups.slice(1) : groups;
  const stop = texts.findIndex(
    ({ before }, at) => at > 0 && before !== "space",
  );
  const head = stop === -1 ? texts : texts.slice(0, stop);
  const [first, second] = head;
  if (first === undefined) return [];
  const pieces = head.flatMap(piecesOf);
  // "SWIFT TELECOMS LTD" is a company.
  const isName = COMPANY_ENDINGS.includes(second?.text.toLowerCase() ?? "");
  if (isSwift(pieces, asked !== "no" && !isName)) {
    const code = pieces.join("");
    // "DEMOSGSG DEM": the last three are a branch, or the next word.
    const both =
      pieces.length === 2 && pieces[0]?.length === 8 && !/XXX$/i.test(code);
    return [
      ...(both ? [code, code.slice(0, 8)] : [code]).map((value) =>
        swift(value, first.from),
      ),
      ...codesIn(texts.slice(head.length), asked === "clearly"),
    ];
  }
  const withDigit = codesIn(texts, false);
  if (withDigit.length > 0) return withDigit;
  if (asked === "no" || isName) return [];
  if (second === undefined || !isSwift(piecesOf(first), true)) {
    return asked === "clearly" ? codesIn(texts, true) : [];
  }
  // "PAYMENT BY SWIFT. SHIPMENT IN MAY": the sentence with the label has ended.
  if (asked === "maybe" && /^[.,;]\s/.test(text)) return [];
  // In a line of capitals the word may be a bank's name, or any other one.
  const isApart = /[a-z]/.test(second.text) && !/^bank/i.test(second.text);
  return [
    swift(first.text, first.from, asked === "clearly" && isApart),
    ...codesIn(texts.slice(1), asked === "clearly"),
  ];
}
