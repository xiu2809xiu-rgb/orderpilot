import { wordsOf } from "../extraction/po-rule-pieces.js";
import { COMPANY_ENDINGS } from "../extraction/po-rule-words.js";
import { beforeDetails } from "./bank-detail-text.js";
import { LINE_BREAK } from "./printed-groups.js";

// The name after a label of a payment box (#633, ADR 0113): one line, without
// the punctuation around it, the address behind it or the words of a cheque. It
// is shown to a person, so it never holds a number of a bank detail.

const NAME_MAX = 120;
/** As much of a text as is looked at for a name. */
export const LOOKS_FOR_NAME = NAME_MAX * 2;
const FEWEST_LETTERS = 3;

const BEFORE_NAME = /^[\s:;,.|)\-\p{Pd}\p{Pi}\p{Pf}"']+/u;
const COURTESY = /^(?:m\/s|messrs)\b[\s.]*/i;
const ENDS_NAME = /[\s:;,/|#\-\p{Pd}\p{Pi}\p{Pf}"']/u;

const ENDINGS: ReadonlySet<string> = new Set(COMPANY_ENDINGS);
/** These also stand inside a name ("Demo Group Supplies Ltd"), so only a sign after one ends it. */
const LOOSE_ENDINGS: ReadonlySet<string> = new Set([
  ...["co", "company", "corp", "corporation", "group", "holdings"],
  ...["private", "pte", "pvt"],
]);
/** Between two endings of one name: "Co., Ltd", "(Pte) Ltd", "Co (Singapore) Ltd". */
const BETWEEN_ENDINGS = /^[\s.,)]*(?:\([^()]{0,40}\)[\s.,]*)?/;
const SIGN_AFTER = /^[.)]*\s*(?:[,;:|/([]|\p{Pd}\s)/u;
/** A word of an address, of a bank or of a cheque. */
const WORD_AFTER =
  /^[.)]*\s+(?:(?:add|addr|address|attn|at|by|for|of|via|with|only|no|unit|room|floor|bank|swift|bic|iban|account|acct|a\/c|c\/o|p\.?\s?o\.?\s?box)\b|or\s+(?:order|bearer)\b)/i;
/** A house number, or another label and its value: "UEN 000000001A", "Demo tax no: 1". */
const VALUE_AFTER =
  /^[.)]*\s+(?:[^\s:]{1,20}\s+){0,2}(?:[0-9]|[^\s:]{1,20}\s?:)/;
const ADDRESS =
  /[\s,]+p\.?\s?o\.?\s?box\b|,\s*(?:(?:no|unit|room|block|blk)\.?\s*|#\s*)?[0-9]/i;
const CHEQUE_WORDS = /\s+(?:or\s+(?:order|bearer)|only)[\s.]*$/i;

/** The line up to the end of the company's name in it, when an address or a note follows. */
function toCompanyEnd(line: string): string {
  const [, ...words] = wordsOf(line);
  const endings = words.filter(({ w }) => ENDINGS.has(w));
  for (const [at, { w, end }] of endings.entries()) {
    const rest = line.slice(end);
    const later = endings[at + 1];
    const between = BETWEEN_ENDINGS.exec(rest)?.[0].length ?? 0;
    if (later?.start === end + between) continue;
    if (SIGN_AFTER.test(rest)) return line.slice(0, end);
    if (LOOSE_ENDINGS.has(w)) continue;
    const isOver = later === undefined && VALUE_AFTER.test(rest);
    if (isOver || WORD_AFTER.test(rest)) return line.slice(0, end);
  }
  const address = ADDRESS.exec(line)?.index ?? line.length;
  return line.slice(0, address).replace(CHEQUE_WORDS, "");
}

/** The name a text starts with, or null when it holds none. "(Reg. No. 000000001A)" goes with its bracket. */
export function nameIn(text: string): string | null {
  const [line = ""] = text
    .slice(0, LOOKS_FOR_NAME)
    .replace(BEFORE_NAME, "")
    .replace(COURTESY, "")
    .split(LINE_BREAK);
  let name = beforeDetails(toCompanyEnd(line)).slice(0, NAME_MAX);
  const bracket = name.lastIndexOf("(");
  if (bracket > name.lastIndexOf(")")) name = name.slice(0, bracket);
  while (name !== "" && ENDS_NAME.test(name.slice(-1))) {
    name = name.slice(0, -1);
  }
  return (name.match(/\p{L}/gu)?.length ?? 0) >= FEWEST_LETTERS ? name : null;
}

/** One company in two spellings: "Demo Vendor Pte. Ltd." and "DEMO VENDOR PTE LTD". */
export const sameName = (name: string): string =>
  wordsOf(name)
    .map((word) => word.w)
    .join(" ");

/** What stands beside "Spectra" in our own name. */
const OUR_WORDS: ReadonlySet<string> = new Set([
  ...["innovations", "demo", "singapore", "s"],
  ...COMPANY_ENDINGS,
]);

/**
 * Stricter than `namesSpectra`, because our own payee is what spares a person
 * the question: "Demo Vendor Ltd, for Spectra's PO 7" pays a vendor, and
 * "Spectra Trading Ltd" may be another company.
 */
export function isOurName(name: string): boolean {
  const [first, ...others] = wordsOf(name).map(({ w }) => w);
  return first === "spectra" && others.every((word) => OUR_WORDS.has(word));
}
