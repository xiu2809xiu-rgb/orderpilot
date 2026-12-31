import {
  DOCUMENT_SEARCH_MIN,
  type ClassifiedDocumentType,
} from "@orderpilot/shared";
import { singularOf } from "../../../common/word-forms.js";
import { filingKey } from "./document-filing-record.js";

/** One thing to look for, and where it counts. */
export interface CabinetTerm {
  /**
   * In lower case: the word, and then every other way it may be written. One of
   * them in the labels is enough. The labels are a document's file name, company,
   * numbers, type and order.
   */
  readonly texts: readonly [string, ...string[]];
  /** Its letters and digits alone, for the PO number, the document number and the part numbers. Null when it is too short to mean one. */
  readonly key: string | null;
  /**
   * The same as an order's or a customer's number with its marks:
   * "so202612020001" is SO-20261202-0001, and "c0036" is C-0036. A filing keeps
   * no key of these two, as it does of a PO number.
   */
  readonly numbers: readonly string[];
  /** The type it is another name for, or null. */
  readonly type: ClassifiedDocumentType | null;
  /**
   * The letters and digits of the number that it says is a PO number, as "PO" does
   * in "PO 4500123" and in "PO-4500123". Many papers quote that number without the
   * word, and they hold this term as well. Null when it says so of none.
   */
  readonly poNumber: string | null;
  /**
   * True when it counts only where a word or a number begins. Two letters stand
   * inside half the words there are: "pi" is in "shipping" and in "capital".
   */
  readonly atStart: boolean;
}

interface OtherName {
  /** Its words in the singular. A plural of three letters stands here itself, because the rule for plurals leaves it alone. */
  readonly words: readonly string[];
  readonly type: ClassifiedDocumentType;
}

/**
 * What people in this trade call a type besides the words it is filed under,
 * such as "proforma invoice". Without these "PI 7731" would find nothing.
 */
const OTHER_NAMES: readonly OtherName[] = [
  { words: ["purchase", "order"], type: "CUSTOMER_PO" },
  { words: ["order"], type: "CUSTOMER_PO" },
  { words: ["pos"], type: "CUSTOMER_PO" },
  { words: ["pi"], type: "PROFORMA_INVOICE" },
  { words: ["pis"], type: "PROFORMA_INVOICE" },
  { words: ["commercial", "invoice"], type: "SALES_INVOICE" },
  { words: ["tax", "invoice"], type: "SALES_INVOICE" },
  { words: ["pl"], type: "PACKING_LIST" },
  { words: ["pls"], type: "PACKING_LIST" },
  { words: ["air", "waybill"], type: "AWB" },
  { words: ["airway", "bill"], type: "AWB" },
  { words: ["airwaybill"], type: "AWB" },
  { words: ["waybill"], type: "AWB" },
  { words: ["bl"], type: "BILL_OF_LADING" },
  { words: ["bls"], type: "BILL_OF_LADING" },
  { words: ["bol"], type: "BILL_OF_LADING" },
];

/** In the plural they are the type and no more: "orders 2026" asks for POs. */
const SAYS_PO_NUMBER: ReadonlySet<string> = new Set(["po", "order"]);

/** "PO-4500123" and "po4500123", but not "portland-4". */
const PO_IN_FRONT = /^po(?:[^\p{L}\p{N}]+|(?=\d))/u;

/** The order numbers of OrderPilot itself. */
const OWN_ORDER = /^so\d/;

/** Blanks, and the marks people put between words, as in "PO#4500123", "PI: 7731" and "PO No.4500123". */
const BETWEEN_WORDS = /[\s#:;,]+|(?<=\p{L})\.(?=\d)/u;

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

/** Letters with a dot or a slash after each: "P.O.", "B/L", and "B/Ls". */
const ABBREVIATION = /^(?:\p{L}[./])+\p{L}s?$/u;

/** An order's or a customer's number by its letters and digits. More letters than four are a name. */
const LETTERS_THEN_DIGITS = /^([a-z]{1,4})(\d+)$/;

/** The digits of the day in OrderPilot's own numbers, as in SO-20261202-0001. */
const DAY_DIGITS = 8;

/** Two Latin letters. Two digits count anywhere, because people remember how a number ends, and two Chinese characters are a name. */
const TWO_LETTERS = /^[a-z]{2}$/;

/**
 * The ways to look for what a person typed into the cabinet's search box, in
 * their order (P-92 step 2, ADR 0130): all of it in one piece, and then its
 * words one by one. A document has to hold every term of a way. The next way is
 * taken only when the one before it finds nothing, so a search that finds
 * something finds no more than that. One word alone has one way, because all of
 * it is that word. Single characters alone are no way: "q." would find every
 * document with a "q" in it.
 */
export function searchWays(typed: string): readonly (readonly CabinetTerm[])[] {
  const text = typed.trim().toLowerCase().replace(/\s+/g, " ");
  const words = termsOf(wordsOf(text));
  if (words[0]?.texts[0] === text || ABBREVIATION.test(withoutMarks(text))) {
    return [words];
  }
  const whole = [{ ...termOf(text, null), poNumber: poNumberIn(words) }];
  const saysMore = words.some(
    ({ texts: [word] }) => word.length >= DOCUMENT_SEARCH_MIN,
  );
  return saysMore ? [whole, words] : [whole];
}

function wordsOf(text: string): readonly string[] {
  const words = text
    .split(BETWEEN_WORDS)
    .map((word) => withoutMarks(word).replace(/['\u2019]s$/, ""))
    .filter((word) => word !== "" && !LITTLE_WORDS.has(word));
  return [...new Set(words)].slice(0, WORDS_MAX);
}

/** A word without the marks around it, as in "(7731)". The slash inside "b/l" stays. */
const withoutMarks = (word: string): string =>
  word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

const withoutDots = (word: string): string =>
  ABBREVIATION.test(word) ? word.replace(/[./]/g, "") : word;

/** One term for each word, or for the words of another name of a type together. */
function termsOf(words: readonly string[]): readonly CabinetTerm[] {
  const terms: CabinetTerm[] = [];
  let rest = words;
  while (rest.length > 0) {
    const name = OTHER_NAMES.find((one) =>
      one.words.every(
        (word, at) => word === singularOf(withoutDots(rest[at] ?? "")),
      ),
    );
    const own = rest.slice(0, name?.words.length ?? 1);
    rest = rest.slice(own.length);
    const term = wordOf(own, name?.type ?? null);
    const next = rest[0] ?? "";
    // "order SO-20261202-0001": the number says itself what it is.
    if (saysPoNumber(term) && OWN_ORDER.test(filingKey(next) ?? "")) continue;
    const number = saysPoNumber(term) ? next : afterPo(term.texts[0]);
    terms.push({ ...term, poNumber: numberKey(number) });
  }
  return terms;
}

/** The PO number, when no more was typed than "PO" and that number, with blanks in it or not. */
function poNumberIn([first, ...rest]: readonly CabinetTerm[]): string | null {
  if (first === undefined || rest.length === 0) return first?.poNumber ?? null;
  if (!saysPoNumber(first)) return null;
  return numberKey(rest.map(({ texts: [text] }) => text).join(" "));
}

const saysPoNumber = ({ texts: [text] }: CabinetTerm): boolean =>
  SAYS_PO_NUMBER.has(text.split(" ").at(-1) ?? "");

/** What stands after the "PO" that a word begins with, or nothing. */
const afterPo = (word: string): string =>
  PO_IN_FRONT.test(word) ? word.replace(PO_IN_FRONT, "") : "";

/** A number by its letters and digits. Null for a name, and for one digit, which is in nearly every number. */
function numberKey(text: string): string | null {
  const key = filingKey(text) ?? "";
  return key.length >= DOCUMENT_SEARCH_MIN && /\d/.test(key) ? key : null;
}

/**
 * A word, or the words of one name, with every other way to write it: in the
 * singular, with the dots of an abbreviation, and without the marks inside it.
 */
function wordOf(
  words: readonly string[],
  type: ClassifiedDocumentType | null,
): CabinetTerm {
  const plain = words.map(withoutDots);
  const term = termOf(plain.join(" "), type);
  const [text] = term.texts;
  const others = new Set([
    plain.map(singularOf).join(" "),
    words.join(" "),
    term.key ?? text,
  ]);
  others.delete(text);
  return { ...term, texts: [text, ...others], numbers: withMarks(term.key) };
}

/** One thing to look for, just as it was typed. */
function termOf(
  text: string,
  type: ClassifiedDocumentType | null,
): CabinetTerm {
  const key = filingKey(text) ?? "";
  return {
    texts: [text],
    key: key.length >= DOCUMENT_SEARCH_MIN ? key : null,
    numbers: [],
    type,
    poNumber: null,
    atStart: TWO_LETTERS.test(key),
  };
}

function withMarks(key: string | null): readonly string[] {
  const [, letters, digits] = LETTERS_THEN_DIGITS.exec(key ?? "") ?? [];
  if (letters === undefined || digits === undefined) return [];
  const [day, rest] = [digits.slice(0, DAY_DIGITS), digits.slice(DAY_DIGITS)];
  return [
    `${letters}-${digits}`,
    ...(rest === "" ? [] : [`${letters}-${day}-${rest}`]),
  ];
}
