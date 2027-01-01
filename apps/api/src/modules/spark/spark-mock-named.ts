import {
  isCapitalised,
  isKnown,
  setOf,
  type Sentence,
  type Word,
} from "./spark-mock-words.js";

// What a question names besides the kind of paper, as the offline mock reads
// it: a PO number, any other number, a part or a file, and a company. It is what
// find_documents looks for, in the person's own spelling.

/** "PO-4500123", "po4500123" and "PO#4500123" in one word, but not "portland4". */
const PO_NUMBER = /^p[./]?o[./]?(?!\p{L}).*\d/iu;
const SAYS_NUMBER = setOf("no number num nr ref reference");
const HAS_DIGIT = /\d/;

/** Letters and digits with the marks that stand in numbers. */
const NUMBER = /^(?=.*\d)[\p{L}\p{N}][\p{L}\p{N}/_.#&()-]{2,}$/u;
const FILE_NAME = /^.{1,80}\.(?:pdf|png|jpe?g|xlsx|csv)$/i;
/** "12", "2nd", "24-inch", "500pcs", "12.50", "3-5": how many or how much, and no paper's number. */
const HOW_MANY =
  /^\d{1,3}$|^\d+-?(?:st|nd|rd|th|x|pcs?|kg|mb|kb|cm|mm|inch|usd|sgd)$|^\d+[.,]\d+$|^\d{1,2}-\d{1,2}$/;
const YEAR = /^(?:19|20)\d{2}$/;
const BEFORE_AN_AMOUNT = setOf(
  "over under above below than least most usd sgd",
);
const AFTER_AN_AMOUNT = setOf(
  "usd sgd dollars percent pieces pcs units cartons boxes",
);

/** An order, by its own number or by its customer's PO number. */
export interface OrderNamed {
  readonly by: "order" | "po";
  /** The PO number is without its "PO", which many customers leave out. */
  readonly no: string;
}

export interface Numbers {
  readonly texts: readonly string[];
  /** Where the PO number stands, or null when there is none. */
  readonly poAt: number | null;
  /** Where the name of a file stands: it is a paper by itself. */
  readonly fileAt: number | null;
  readonly order: OrderNamed | null;
}

const ORDER_NO = /^SO-[\d-]{3,20}$/i;

/**
 * A PO number in one piece, as an order has it: "po bd 4380" and "PO-BD4380"
 * are both BD-4380, and "PO 4500 123" is 4500123.
 */
function inOnePiece(poNumber: string): string {
  const bare = poNumber
    .toUpperCase()
    .replace(/^P[./]?O(?!\p{L})[\s#:./-]*/u, "");
  return /^[\d\s]+$/.test(bare)
    ? bare.replace(/\s/g, "")
    : bare.replace(/^(\p{L}{2,3})[\s-]?(?=\d+$)/u, "$1-");
}

/** "SO-0051" in "SO-0051's packing list", and any other word as it was typed. */
const ownOf = ({ typed, owner }: Word): string => owner ?? typed;

/** The words from `at` on that make one number: "4500 123" may have a blank in it. */
function digitsFrom({ words, used }: Sentence, at: number): readonly Word[] {
  const first = words[at];
  if (first === undefined || used.has(at) || !HAS_DIGIT.test(first.low)) {
    return [];
  }
  let end = at + 1;
  while (
    !words[end - 1]?.ends &&
    !used.has(end) &&
    /^\d{2,}$/.test(words[end]?.low ?? "")
  ) {
    end += 1;
  }
  return words.slice(at, end);
}

/** "PO 4500123", "PO No. 4500123", "purchase order 4500123" or the number with its PO in one word. */
function poNumberAt(
  sentence: Sentence,
  at: number,
): { readonly text: string; readonly next: number } | null {
  const { words, used } = sentence;
  const word = words[at];
  if (word === undefined || used.has(at)) return null;
  if (PO_NUMBER.test(word.typed)) return { text: ownOf(word), next: at + 1 };
  const spelt = word.low === "purchase" && words[at + 1]?.low === "order";
  if (word.low !== "po" && !spelt) return null;
  let place = at + (spelt ? 2 : 1);
  while (SAYS_NUMBER.has(words[place]?.low ?? "")) place += 1;
  // "PO BD 4380": a few letters are part of the number.
  const { typed: letters = "", low = "", ends } = words[place] ?? {};
  const some =
    /^\p{L}{2,3}$/u.test(letters) && !isKnown(low) && !ends && !used.has(place);
  const digits = digitsFrom(sentence, place + (some ? 1 : 0));
  const [first] = digits;
  if (first === undefined) return null;
  const own = [...(some ? [letters] : []), ...digits.map(ownOf)];
  // "PO PO-BD-4380" says it twice.
  const text = [...(PO_NUMBER.test(first.typed) ? [] : ["PO"]), ...own];
  return { text: text.join(" "), next: place + own.length };
}

/** "part HX MK 750B": its pieces, up to the first that has a digit. */
function partAt(
  { words, used }: Sentence,
  at: number,
): { readonly text: string; readonly next: number } | null {
  if (!/^(?:parts?|p\/n|pn|sku)$/.test(words[at]?.low ?? "")) return null;
  let place = at + 1;
  while (SAYS_NUMBER.has(words[place]?.low ?? "")) place += 1;
  const pieces = words.slice(place, place + 4);
  const last = pieces.findIndex(({ low }) => HAS_DIGIT.test(low));
  const own = pieces.slice(0, last + 1);
  const whole = own.every(
    ({ low, ends }, index) =>
      !used.has(place + index) && !isKnown(low) && (index === last || !ends),
  );
  return own.length > 0 && whole
    ? {
        text: own.map(ownOf).join(" "),
        next: place + own.length,
      }
    : null;
}

/** A number or the name of a file that stands by itself, or null. */
function numberAt(words: readonly Word[], at: number): string | null {
  const word = words[at];
  if (word === undefined) return null;
  const text = ownOf(word);
  if (FILE_NAME.test(text)) return text;
  const isOne =
    NUMBER.test(text) &&
    !HOW_MANY.test(word.low) &&
    !YEAR.test(word.low) &&
    !BEFORE_AN_AMOUNT.has(words[at - 1]?.low ?? "") &&
    !AFTER_AN_AMOUNT.has(words[at + 1]?.low ?? "");
  return isOne ? text : null;
}

/** Between two numbers it says "and also": every word of a search has to fit one paper, so the first is taken. */
const AND_ALSO = setOf("and or & , -");

/** The numbers a sentence names. The answer says which was looked for, so one that is left out is not passed over in silence. */
export function numbersIn(sentence: Sentence): Numbers {
  const { words, used } = sentence;
  const texts: string[] = [];
  let poAt: number | null = null;
  let fileAt: number | null = null;
  let order: OrderNamed | null = null;
  let last = -2;
  for (let at = 0; at < words.length; at += 1) {
    if (used.has(at)) continue;
    const po = poNumberAt(sentence, at);
    const alone = numberAt(words, at);
    const found =
      po ??
      partAt(sentence, at) ??
      (alone === null ? null : { text: alone, next: at + 1 });
    if (found === null) continue;
    const another =
      last === at || (last === at - 1 && AND_ALSO.has(words[last]?.low ?? ""));
    if (!another) {
      texts.push(found.text);
      if (po !== null) {
        poAt ??= at;
        order ??= { by: "po", no: inOnePiece(found.text) };
      }
      if (FILE_NAME.test(found.text)) fileAt ??= at;
      // Its own number says which order it is, whatever else is named.
      if (ORDER_NO.test(found.text) && order?.by !== "order") {
        order = { by: "order", no: found.text.toUpperCase() };
      }
    }
    for (let place = at; place < found.next; place += 1) used.add(place);
    last = found.next;
    at = found.next - 1;
  }
  return { texts, poAt, fileAt, order };
}

/** Something of the trade or of a question, and so not the beginning of a company's name. */
const NOT_A_NAME = setOf(
  "order orders item items product products goods stock shipment shipments shipping delivery payment payments price prices amount total approval approvals review checking confirmation audit auditor auditors customs warehouse finance support logistics management manager approver approvers team boss staff colleague admin sales purchase export import air sea example reference free work job task tasks today yesterday tomorrow day week month quarter year time date dates page pages tablet phone computer email mail mailbox outlook whatsapp inbox folder drive desktop laptop zip excel erp type types kind kinds status state line lines quantity overdue late unpaid paid old open draft missing duplicate wrong final original revised signed scanned printed empty blank other another several few more same different next first second previous current urgent whole full commercial tax pieces pcs units cartons boxes usd sgd confirmed unconfirmed checked unchecked reviewed unreviewed pending failed waiting awaiting needing outstanding received important big small large digital electronic matching unmatched related similar incoming outgoing complete incomplete processed attached linked internal external official",
);
const BEFORE_A_NAME = setOf("from for of by");
/** After these only a word with a capital is taken for a name: "documents with prices", "documents with Quillon on them". */
const BEFORE_A_WRITTEN_NAME = setOf(
  "with about to on mention mentions mentioning contain contains containing naming called named has have",
);
const PARTY = setOf(
  "the our my a customer vendor supplier buyer client company",
);
const LINKS = setOf("and & of");
/** No company in the lists has a name of more words. */
const NAME_WORDS_MAX = 6;

const isNameWord = (sentence: Sentence, at: number): boolean => {
  const word = sentence.words[at];
  if (word === undefined || sentence.used.has(at)) return false;
  return (
    /^[\p{L}\p{N}][\p{L}\p{N}&'\u2019./-]*$/u.test(word.typed) &&
    !isKnown(word.low) &&
    !NOT_A_NAME.has(word.low) &&
    !HOW_MANY.test(word.low)
  );
};

export interface Name {
  readonly text: string;
  readonly at: number;
}

function nameOf(sentence: Sentence, from: number, to: number): Name {
  const own = sentence.words.slice(from, to);
  for (let at = from; at < to; at += 1) sentence.used.add(at);
  const text = own
    .map(({ typed, owner }, index) =>
      index === own.length - 1 ? (owner ?? typed) : typed,
    )
    .join(" ");
  return { text, at: from };
}

/** The words of a name from `start` on, up to a comma or a word that is none of it. */
function endOfName(
  sentence: Sentence,
  start: number,
  isPart: (at: number) => boolean = (at) => isNameWord(sentence, at),
): number {
  const { words } = sentence;
  let end = start;
  while (end - start < NAME_WORDS_MAX) {
    const linked =
      end > start &&
      LINKS.has(words[end]?.low ?? "") &&
      isNameWord(sentence, end + 1) &&
      isCapitalisedAt(sentence, end + 1);
    if (!linked && !isPart(end)) break;
    end += 1;
    if (words[end - 1]?.ends) break;
  }
  return end;
}

const isCapitalisedAt = ({ words }: Sentence, at: number): boolean => {
  const word = words[at];
  return word !== undefined && isCapitalised(word);
};

/** "from Quillon Trading", "by our vendor Halvorn". */
function nameAfter(sentence: Sentence): Name | null {
  const { words, used } = sentence;
  for (const [at, { low, ends }] of words.entries()) {
    const written = BEFORE_A_WRITTEN_NAME.has(low);
    if (used.has(at) || ends || !(written || BEFORE_A_NAME.has(low))) continue;
    let start = at + 1;
    while (PARTY.has(words[start]?.low ?? "") && !words[start]?.ends) {
      start += 1;
    }
    if (written && !isCapitalisedAt(sentence, start)) continue;
    const end = endOfName(sentence, start);
    if (end > start) return nameOf(sentence, start, end);
  }
  return null;
}

const STANDS_BETWEEN = setOf(
  "latest last newest recent confirmed unconfirmed commercial tax sales customer vendor",
);

const SEARCHES = setOf(
  "find show list get got give search look see any there have need want fetch locate open which where",
);

/**
 * "Quillon's packing list", "the Halvorn invoices", and in small letters only
 * "quillon invoices" alone, or "find quillon invoices" with nothing else before it.
 */
function nameBefore(sentence: Sentence, kindAt: number): Name | null {
  const { words } = sentence;
  let end = kindAt;
  while (STANDS_BETWEEN.has(words[end - 1]?.low ?? "")) end -= 1;
  let start = end;
  while (
    isNameWord(sentence, start - 1) &&
    isCapitalisedAt(sentence, start - 1)
  ) {
    start -= 1;
  }
  if (start === end && isNameWord(sentence, end - 1)) {
    let first = end - 1;
    while (isNameWord(sentence, first - 1)) first -= 1;
    const before = words.slice(0, first);
    const asked =
      before.every(({ low }) => isKnown(low)) &&
      before.some(({ low }) => SEARCHES.has(low));
    const isOwner = (words[end - 1]?.owner ?? null) !== null;
    if (asked) start = first;
    else if (isOwner || end === 1) start = end - 1;
  }
  return start < end ? nameOf(sentence, start, end) : null;
}

const SENDS = setOf("sent gave issued made raised wrote emailed shipped");

/** "The invoice Quillon sent", written with a capital and with nothing more said of it. */
function nameBehind(sentence: Sentence, next: number): Name | null {
  const { words, used } = sentence;
  const end = endOfName(
    sentence,
    next,
    (at) => isNameWord(sentence, at) && isCapitalisedAt(sentence, at),
  );
  const follows = words[end];
  const whole =
    follows === undefined || used.has(end) || SENDS.has(follows.low);
  return end > next && whole ? nameOf(sentence, next, end) : null;
}

/** The company a sentence names, or whatever else stands where one would. */
export function nameIn(
  sentence: Sentence,
  kinds: readonly { readonly at: number; readonly next: number }[],
): Name | null {
  const after = nameAfter(sentence);
  if (after !== null) return after;
  for (const { at, next } of kinds) {
    const beside = nameBefore(sentence, at) ?? nameBehind(sentence, next);
    if (beside !== null) return beside;
  }
  return null;
}
