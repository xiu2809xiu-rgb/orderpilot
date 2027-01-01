import type { CabinetTerm } from "./cabinet-search.js";
import { filingKey } from "./document-filing-record.js";

/** The most that may be wrong in a number. Two neighbours that changed places are one slip. */
const SLIPS_MAX = 2;

const DIGIT = /\d/;
/** Five letters in a row are a name. A number has fewer, as in PO-BD-4380 and INV-2026-0034. */
const NAME = /\p{L}{5}/u;
const BETWEEN_WORDS = /[^\p{L}\p{N}]+/u;

/** A document that trigrams brought up, and where its filing says a number. */
export interface CloseDocument {
  readonly id: string;
  /** The places of the terms that only its labels, its PO number or its own number came close to, and neither its type nor a part number. */
  readonly byNumber: readonly number[];
  readonly poKey: string | null;
  readonly documentNoKey: string | null;
  readonly searchText: string;
}

/**
 * The numbers among what somebody typed (ADR 0133, decision 10). Trigrams bring
 * up what begins alike, and they cannot tell a slip from another number:
 * PO-BD-4999 shares as much with PO-BD-4380 as PO-BD-3480 does, in which two
 * digits changed places. So what they bring up by a number is looked at here,
 * character by character.
 */
export class TypedNumbers {
  constructor(private readonly terms: readonly CabinetTerm[]) {}

  /** Whether a document holds each of them, but for two slips at most. */
  areAlmostIn(found: CloseDocument): boolean {
    return this.terms.every(
      (term, at) => !found.byNumber.includes(at) || isAlmostIn(term, found),
    );
  }
}

function isAlmostIn(
  { texts: [text], poNumber }: CabinetTerm,
  found: CloseDocument,
): boolean {
  // A name may be what fits, also where a number stands beside it.
  const isNumber = DIGIT.test(text) && (poNumber !== null || !NAME.test(text));
  if (!isNumber) return true;
  const typed = withoutPo(poNumber ?? filingKey(text) ?? "");
  const wordsTyped = text.split(BETWEEN_WORDS).length;
  return numbersOf(found, wordsTyped).some((number) =>
    isWithin(SLIPS_MAX, typed, withoutPo(number)),
  );
}

/** Its two numbers, and its labels by one word and by as many together as were typed: a file is named "PO 4500123" or "PO4500123". */
function numbersOf(
  { poKey, documentNoKey, searchText }: CloseDocument,
  wordsTyped: number,
): readonly string[] {
  const words = searchText.split(BETWEEN_WORDS);
  const runs = words.flatMap((_, from) =>
    Array.from({ length: wordsTyped }, (_, more) =>
      words.slice(from, from + more + 1).join(""),
    ),
  );
  return [poKey ?? "", documentNoKey ?? "", ...runs].filter((number) =>
    DIGIT.test(number),
  );
}

/** People leave the "PO" of a number out, and so do papers. */
const withoutPo = (key: string): string => key.replace(/^po/, "");

/** Whether one becomes the other when so many characters at most are changed, added, left out, or swapped with the next. */
function isWithin(slips: number, one: string, other: string): boolean {
  if (one === other) return true;
  const [first, second] = [one.charAt(0), one.charAt(1)];
  const [rest, others] = [one.slice(1), other.slice(1)];
  const isSame = first !== "" && other.startsWith(first);
  if (isSame) return isWithin(slips, rest, others);
  if (slips === 0) return false;
  const isSwapped = second !== "" && other.startsWith(second + first);
  return (
    isWithin(slips - 1, rest, others) ||
    isWithin(slips - 1, rest, other) ||
    isWithin(slips - 1, one, others) ||
    (isSwapped && isWithin(slips - 1, one.slice(2), other.slice(2)))
  );
}
