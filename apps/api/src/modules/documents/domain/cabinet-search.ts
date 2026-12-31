import {
  DOCUMENT_SEARCH_MIN,
  type ClassifiedDocumentType,
} from "@orderpilot/shared";
import { singularOf } from "../../../common/word-forms.js";
import { filingKey } from "./document-filing-record.js";

/** One thing to look for, and where it counts. */
export interface CabinetTerm {
  /**
   * In lower case: as it was typed, and then in the singular when it is a plural.
   * One of them in the labels is enough. The labels are a document's file name,
   * company, numbers, type and order.
   */
  readonly texts: readonly [string, ...string[]];
  /** Its letters and digits alone, for the PO number, the document number and the part numbers. Null when it is too short to mean one. */
  readonly key: string | null;
  /** The type it is another name for, or null. */
  readonly type: ClassifiedDocumentType | null;
  /**
   * True when it counts only where a word or a number begins. Two letters stand
   * inside half the words there are: "pi" is in "shipping" and in "capital".
   */
  readonly atStart: boolean;
}

interface OtherName {
  /** Its words in the singular. */
  readonly words: readonly string[];
  readonly type: ClassifiedDocumentType;
}

/**
 * What Spectra's staff call a type besides the words it is filed under, such as
 * "proforma invoice". Without these "PI 7731" would find nothing.
 */
const OTHER_NAMES: readonly OtherName[] = [
  { words: ["purchase", "order"], type: "CUSTOMER_PO" },
  { words: ["pos"], type: "CUSTOMER_PO" },
  { words: ["pi"], type: "PROFORMA_INVOICE" },
  { words: ["pis"], type: "PROFORMA_INVOICE" },
  { words: ["commercial", "invoice"], type: "SALES_INVOICE" },
  { words: ["tax", "invoice"], type: "SALES_INVOICE" },
  { words: ["pl"], type: "PACKING_LIST" },
  { words: ["air", "waybill"], type: "AWB" },
  { words: ["airway", "bill"], type: "AWB" },
  { words: ["waybill"], type: "AWB" },
  { words: ["bl"], type: "BILL_OF_LADING" },
  { words: ["b/l"], type: "BILL_OF_LADING" },
  { words: ["bol"], type: "BILL_OF_LADING" },
];

/** Blanks, and the marks people put between words, as in "PO#4500123" and "PI: 7731". */
const BETWEEN_WORDS = /[\s#:;,]+/;

/** They say nothing about a document: "all files for Quillon", "PO number 4500123". */
const LITTLE_WORDS: ReadonlySet<string> = new Set([
  "a",
  "all",
  "an",
  "and",
  "by",
  "document",
  "documents",
  "file",
  "files",
  "for",
  "from",
  "in",
  "my",
  "no",
  "number",
  "of",
  "on",
  "the",
  "to",
  "with",
]);

/** Each word is one more condition for the database, and nobody names a document with more. */
const WORDS_MAX = 10;

/** Two Latin letters. Two digits count anywhere, because people remember how a number ends, and two Chinese characters are a name. */
const TWO_LETTERS = /^[a-z]{2}$/;

/**
 * The ways to look for what a person typed into the cabinet's search box, in
 * their order (P-92 step 2, ADR 0130): all of it in one piece, and then its
 * words one by one. A document has to hold every term of a way. The next way is
 * taken only when the one before it finds nothing, so a search that finds
 * something finds no more than that. One word alone has one way, because all of
 * it is that word.
 */
export function searchWays(typed: string): readonly (readonly CabinetTerm[])[] {
  const text = typed.trim().toLowerCase().replace(/\s+/g, " ");
  const words = termsOf(wordsOf(text));
  const [first, second] = words;
  if (second === undefined && first?.texts[0] === text) return [words];
  const whole = [termOf([text], null)];
  return first === undefined ? [whole] : [whole, words];
}

function wordsOf(text: string): readonly string[] {
  const words = text
    .split(BETWEEN_WORDS)
    .map(withoutMarks)
    .filter((word) => word !== "" && !LITTLE_WORDS.has(word));
  return [...new Set(words)].slice(0, WORDS_MAX);
}

/** A word without the marks around it, as in "(7731)". The slash inside "b/l" stays. */
const withoutMarks = (word: string): string =>
  word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** One term for each word, or for the words of another name of a type together. */
function termsOf(words: readonly string[]): readonly CabinetTerm[] {
  const terms: CabinetTerm[] = [];
  let rest = words;
  while (rest.length > 0) {
    const name = OTHER_NAMES.find((one) =>
      one.words.every((word, at) => word === singularOf(rest[at] ?? "")),
    );
    const own = rest.slice(0, name?.words.length ?? 1);
    const text = own.join(" ");
    const singular = own.map(singularOf).join(" ");
    terms.push(
      termOf(singular === text ? [text] : [text, singular], name?.type ?? null),
    );
    rest = rest.slice(own.length);
  }
  return terms;
}

function termOf(
  texts: CabinetTerm["texts"],
  type: ClassifiedDocumentType | null,
): CabinetTerm {
  const key = filingKey(texts[0]);
  return {
    texts,
    key: key !== null && key.length >= DOCUMENT_SEARCH_MIN ? key : null,
    type,
    atStart: TWO_LETTERS.test(key ?? ""),
  };
}
