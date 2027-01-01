import {
  isSmall,
  leaveOut,
  lowAt,
  setOf,
  use,
  type Sentence,
  type Word,
} from "./words.js";

// The numbers a question names, as the offline mock reads them: a PO number, an
// order, a part, a file, and any other number that stands on a paper. Each is
// one thing to look for, in the person's own spelling.

/** "PO-4500123", "po4500123" and "PO#4500123" in one word, but not "portland4". */
const PO_NUMBER = /^p[./]?o[./]?(?!\p{L}).*\d/iu;
const SAYS_NUMBER = setOf("no number num nr ref reference");
const HAS_DIGIT = /\d/;

/** Letters and digits with the marks that stand in numbers. */
const NUMBER = /^(?=.*\d)[\p{L}\p{N}][\p{L}\p{N}/_.#&()-]{2,}$/u;
const FILE_NAME = /^.{1,80}\.(?:pdf|png|jpe?g|xlsx|csv)$/i;
/** "12", "2nd", "24-inch", "500pcs", "12.50", "50,000", "3-5" and "5pm": how many, how much or when, and no paper's number. */
const HOW_MANY =
  /^\d{1,3}$|^\d+-?(?:st|nd|rd|th|x|pcs?|kg|mb|kb|cm|mm|inch|usd|sgd|am|pm)$|^\d+[.,]\d+$|^\d{1,2}-\d{1,2}$/;
export const isHowMany = (low: string): boolean => HOW_MANY.test(low);
const YEAR = /^(?:19|20)\d{2}$/;
const BEFORE_AN_AMOUNT = setOf(
  "over under above below than least most usd sgd",
);
const AFTER_AN_AMOUNT = setOf(
  "usd sgd dollars percent piece pieces pc pcs unit units carton cartons box boxes sets nos",
);

/** An order, by its own number or by its customer's PO number. */
export interface OrderNamed {
  readonly by: "order" | "po";
  /** The PO number is without its "PO", which many customers leave out. */
  readonly no: string;
}

export interface NumberAt {
  readonly at: number;
  readonly next: number;
  readonly text: string;
  /** The order that it names, or null. */
  readonly order: OrderNamed | null;
  /** The name of a file is a paper by itself. */
  readonly isFile: boolean;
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

/** Where a number starts when words such as "no." stand before it. */
function afterSaysNumber(sentence: Sentence, at: number): number {
  let place = at;
  while (SAYS_NUMBER.has(lowAt(sentence, place))) place += 1;
  return place;
}

interface Found {
  readonly text: string;
  readonly next: number;
}

/** The words from `at` on that make one number: "4500 123" may have a blank in it. */
function digitsFrom(sentence: Sentence, at: number): readonly Word[] {
  const { words, used } = sentence;
  if (used.has(at) || !HAS_DIGIT.test(lowAt(sentence, at))) return [];
  let end = at + 1;
  while (
    !words[end - 1]?.ends &&
    !used.has(end) &&
    /^\d{2,}$/.test(lowAt(sentence, end)) &&
    !AFTER_AN_AMOUNT.has(lowAt(sentence, end + 1))
  ) {
    end += 1;
  }
  return words.slice(at, end);
}

/** "PO 4500123", "PO No. 4500123", "purchase order 4500123" or the number with its PO in one word. */
function poNumberAt(sentence: Sentence, at: number): Found | null {
  const { words } = sentence;
  const word = words[at];
  if (word === undefined) return null;
  if (PO_NUMBER.test(word.typed)) return { text: ownOf(word), next: at + 1 };
  const spelt = word.low === "purchase" && lowAt(sentence, at + 1) === "order";
  if (word.low !== "po" && !spelt) return null;
  const place = afterSaysNumber(sentence, at + (spelt ? 2 : 1));
  // "PO BD 4380": a few letters are part of the number.
  const { typed: letters = "", low = "" } = words[place] ?? {};
  const some = /^\p{L}{2,3}$/u.test(letters) && !isSmall(low);
  const digits = digitsFrom(sentence, place + (some ? 1 : 0));
  const [first] = digits;
  if (first === undefined) return null;
  const own = [...(some ? [letters] : []), ...digits.map(ownOf)];
  // "PO PO-BD-4380" says it twice.
  const text = [...(PO_NUMBER.test(first.typed) ? [] : ["PO"]), ...own];
  return { text: text.join(" "), next: place + own.length };
}

/** "part HX MK 750B": its pieces, up to the first that has a digit. */
function partAt(sentence: Sentence, at: number): Found | null {
  if (!/^(?:parts?|p\/n|pn|sku)$/.test(lowAt(sentence, at))) return null;
  const place = afterSaysNumber(sentence, at + 1);
  const pieces = sentence.words.slice(place);
  const last = pieces.findIndex(({ low }) => HAS_DIGIT.test(low));
  const own = pieces.slice(0, last + 1);
  const whole = own.every(
    ({ low }, index) => !sentence.used.has(place + index) && !isSmall(low),
  );
  return own.length > 0 && whole
    ? { text: own.map(ownOf).join(" "), next: place + own.length }
    : null;
}

/** A number or the name of a file that stands by itself. */
function numberAt(sentence: Sentence, at: number): Found | null {
  const word = sentence.words[at];
  if (word === undefined) return null;
  const found = { text: ownOf(word), next: at + 1 };
  if (FILE_NAME.test(found.text)) return found;
  const isOne =
    NUMBER.test(found.text) &&
    !HOW_MANY.test(word.low) &&
    !YEAR.test(word.low) &&
    !BEFORE_AN_AMOUNT.has(lowAt(sentence, at - 1)) &&
    !AFTER_AN_AMOUNT.has(lowAt(sentence, at + 1));
  return isOne ? found : null;
}

function orderOf(text: string, isPo: boolean): OrderNamed | null {
  if (ORDER_NO.test(text)) return { by: "order", no: text.toUpperCase() };
  return isPo ? { by: "po", no: inOnePiece(text) } : null;
}

/** "POs 4500123 to 4500125": no search takes all between two numbers, so the first is looked for and the answer names the rest. */
function withoutRanges(
  sentence: Sentence,
  numbers: readonly NumberAt[],
): readonly NumberAt[] {
  return numbers.filter((one, index) => {
    const link = one.at - 1;
    const isEnd =
      numbers[index - 1]?.next === link &&
      /^(?:to|till|until|through|thru|-)$/.test(lowAt(sentence, link));
    if (isEnd) leaveOut(sentence, [{ at: link, next: one.next }]);
    return !isEnd;
  });
}

/** Every number that a sentence names, in its order. */
export function numbersIn(sentence: Sentence): readonly NumberAt[] {
  const numbers: NumberAt[] = [];
  for (const at of sentence.words.keys()) {
    if (sentence.used.has(at)) continue;
    const po = poNumberAt(sentence, at);
    const found = po ?? partAt(sentence, at) ?? numberAt(sentence, at);
    if (found === null) continue;
    // "Invoice no. 88020": the word before only says that a number follows.
    let start = at;
    while (SAYS_NUMBER.has(lowAt(sentence, start - 1))) start -= 1;
    numbers.push({
      ...found,
      at: start,
      order: orderOf(found.text, po !== null),
      isFile: FILE_NAME.test(found.text),
    });
    use(sentence, start, found.next);
  }
  return withoutRanges(sentence, numbers);
}
