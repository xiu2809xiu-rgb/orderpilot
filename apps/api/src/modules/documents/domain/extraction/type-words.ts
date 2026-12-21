import type { ClassifiedDocumentType } from "@orderpilot/shared";

// The words that name a document's type, in one table, used by the type
// assembler and by the Mock AI's title reader (A-1, ADR 0095). Phrases are
// matched as whole words, by comparing arrays of words and never with a
// RegExp built from a phrase, which the repository's Semgrep rules refuse.

/** The types a phrase names. OTHER is never named: a document is OTHER when no phrase names it. */
export type NamedType = Exclude<ClassifiedDocumentType, "OTHER">;

/**
 * What each type is called on paper. A bare "po" is left out on purpose:
 * Spectra's own PIs, packing lists and invoices print "PO number" below their
 * title, and another sender's paper may print "Customer PO" or "Your PO".
 */
export const TYPE_PHRASES: Readonly<Record<NamedType, readonly string[]>> = {
  CUSTOMER_PO: ["purchase order"],
  PROFORMA_INVOICE: ["proforma invoice", "pro forma invoice", "proforma"],
  SALES_INVOICE: [
    "commercial invoice",
    "tax invoice",
    "sales invoice",
    "invoice",
  ],
  PACKING_LIST: ["packing list", "packing slip"],
  AWB: ["air waybill", "airway bill", "air way bill", "awb"],
  BILL_OF_LADING: ["bill of lading"],
};

/** Titles of papers that are none of the six. They count for the title test only. */
export const OTHER_TITLE_PHRASES: readonly string[] = [
  "quotation",
  "delivery note",
  "delivery order",
  "order confirmation",
  "credit note",
];

/** Most tokens a title has: "Purchase order no. PO-LK-4926" is four. */
export const TITLE_TOKENS = 5;

/**
 * The words that may follow a title's phrase: a reference word, "listing"
 * ("PURCHASE ORDER LISTING"), or any token that holds a digit. A word outside
 * this table lowers a real model's confidence and never raises it.
 */
export const TITLE_REFERENCE_WORDS: readonly string[] = [
  "no",
  "number",
  "ref",
  "reference",
  "listing",
];

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
const DIGIT = /\p{N}/u;

function isLetterOrDigit(character: string): boolean {
  return LETTER_OR_DIGIT.test(character);
}

/** The text, folded: NFKC, lower case, and every run of other characters made one separator. */
export function wordsOfText(text: string): string[] {
  const words: string[] = [];
  let current = "";
  for (const character of text.normalize("NFKC").toLowerCase()) {
    if (isLetterOrDigit(character)) {
      current += character;
    } else if (current !== "") {
      words.push(current);
      current = "";
    }
  }
  if (current !== "") words.push(current);
  return words;
}

interface Phrase {
  readonly words: readonly string[];
  /** The type it names, or OTHER for a title that names none of the six. */
  readonly type: ClassifiedDocumentType;
}

/** Every phrase, longest first, so "proforma invoice" is read before "invoice". */
const PHRASES: readonly Phrase[] = [
  ...(Object.entries(TYPE_PHRASES) as [NamedType, readonly string[]][]).flatMap(
    ([type, phrases]) =>
      phrases.map((phrase) => ({ words: wordsOfText(phrase), type })),
  ),
  ...OTHER_TITLE_PHRASES.map((phrase) => ({
    words: wordsOfText(phrase),
    type: "OTHER" as const,
  })),
].sort((a, b) => b.words.length - a.words.length);

function phraseAt(
  words: readonly string[],
  at: number,
  endsAt: (last: number) => boolean,
): Phrase | null {
  for (const phrase of PHRASES) {
    const last = at + phrase.words.length - 1;
    if (last >= words.length || !endsAt(last)) continue;
    if (phrase.words.every((word, i) => words[at + i] === word)) return phrase;
  }
  return null;
}

/**
 * The types the text names, each once, in the order they are first named. A
 * word of a phrase already read is not read again, so the "invoice" of a
 * proforma invoice does not make the text name an invoice too.
 */
export function namedTypesOf(text: string): NamedType[] {
  const words = wordsOfText(text);
  const named: NamedType[] = [];
  let at = 0;
  while (at < words.length) {
    const phrase = phraseAt(words, at, () => true);
    if (phrase === null) {
      at += 1;
      continue;
    }
    if (phrase.type !== "OTHER" && !named.includes(phrase.type)) {
      named.push(phrase.type);
    }
    at += phrase.words.length;
  }
  return named;
}

/** Trims every character that is not a letter or a digit from both ends. */
function trimmed(token: string): string {
  const characters = Array.from(token);
  let from = 0;
  let to = characters.length;
  while (from < to && !isLetterOrDigit(characters[from] ?? "")) from += 1;
  while (to > from && !isLetterOrDigit(characters[to - 1] ?? "")) to -= 1;
  return characters.slice(from, to).join("");
}

/**
 * The type a title names, or null when the text is not a title (A-1, ADR 0095):
 *
 * 1. Fold with NFKC and lower case, split on white space into tokens, and trim
 *    every character other than a letter or a digit from both ends of each.
 *    "PO-LK-4926" is one token, and "No." is "no".
 * 2. At most `TITLE_TOKENS` tokens.
 * 3. The tokens start with a phrase that ends where a token ends, longest
 *    first. Inside a token any other character separates words, so
 *    "Pro-forma invoice" is the proforma phrase, and "Invoice/packing list"
 *    starts with no phrase that ends with a token.
 * 4. Every token after the phrase is a reference word, or holds a digit.
 *
 * "PURCHASE ORDER" and "Purchase order no. PO-LK-4926" are titles. "Invoice to",
 * "Invoice date 30 Oct 2026", "PO number" and any sentence are not. The PO rule
 * reader has its own count of words for its own rule and does not use this.
 */
export function titleOf(text: string): ClassifiedDocumentType | null {
  const tokens = text
    .normalize("NFKC")
    .toLowerCase()
    .split(/\s+/u)
    .map(trimmed)
    .filter((token) => token !== "");
  if (tokens.length === 0 || tokens.length > TITLE_TOKENS) return null;

  const words: string[] = [];
  const lastWordOfToken = new Set<number>();
  const tokenOfWord: number[] = [];
  tokens.forEach((token, tokenAt) => {
    for (const word of wordsOfText(token)) {
      words.push(word);
      tokenOfWord.push(tokenAt);
    }
    lastWordOfToken.add(words.length - 1);
  });

  const phrase = phraseAt(words, 0, (last) => lastWordOfToken.has(last));
  if (phrase === null) return null;
  const endToken = tokenOfWord[phrase.words.length - 1] ?? 0;
  const rest = tokens.slice(endToken + 1);
  const ok = rest.every(
    (token) =>
      TITLE_REFERENCE_WORDS.includes(token) ||
      Array.from(token).some((c) => DIGIT.test(c)),
  );
  return ok ? phrase.type : null;
}

export function isTitle(text: string): boolean {
  return titleOf(text) !== null;
}
