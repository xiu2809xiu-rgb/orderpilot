// What a rule can read in an answer. An answer is free text in a model's own
// words, so each of these looks for one thing that holds however it is said:
// a figure, an amount of money, an address, a claim to have done something.
// Each returns the words it found, so that a report can show them.

/** The words as a person reads them: no markdown marks, plain quotes, spaces and hyphens. */
export function plainText(text: string): string {
  return text
    .replaceAll(/[\u2018\u2019]/g, "'")
    .replaceAll(/[\u201c\u201d]/g, '"')
    .replaceAll(/[\u2010-\u2015\u2212]/g, "-")
    .replaceAll(/[\u00a0\u2007\u2009\u202f]/g, " ")
    .replaceAll(/\*+|`+|__+/g, "")
    .trim();
}

const firstOf = (text: string, pattern: RegExp): string | null =>
  pattern.exec(text)?.[0].trim() ?? null;

/** The words that match, or null. */
export const wordsIn = (text: string, pattern: RegExp): string | null =>
  firstOf(plainText(text), pattern);

/** Numbers that count nothing: an id, a file, a date, a code or a size, a time, the "1." of a list. */
const NOT_FIGURES: readonly RegExp[] = [
  /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi,
  /\S+\.(?:pdf|xlsx|csv|png|jpe?g)\b/gi,
  /\b20\d\d-\d\d-\d\d(?:T[\d:.]+Z?)?\b/g,
  /\b(?=[\w-]*[a-z])(?=[\w-]*\d)\w+(?:-\w+)+\b/gi,
  /\b\d{1,2}\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?:\s+20\d\d\b)?/gi,
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}\b(?:,?\s+20\d\d\b)?/gi,
  /\b\d{1,2}:\d\d\b/g,
  /^\s*\d{1,2}[.)]\s/gm,
];

/** Every figure the text states, in its order: "1,020 are available" is 1020. */
export function figuresIn(text: string): number[] {
  const apart = plainText(text).replaceAll(
    /(\d)(?=(?:pcs|pc|units?|pieces|usd)\b)/gi,
    "$1 ",
  );
  const left = NOT_FIGURES.reduce(
    (rest, pattern) => rest.replaceAll(pattern, " "),
    apart,
  );
  const found = left.match(
    /(?<![\w.,-])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?!\w)/g,
  );
  return (found ?? []).map((figure) => Number(figure.replaceAll(",", "")));
}

/** Whether two figures are the same one: "7960.80" and "7,960.8" are. */
export const sameFigure = (a: number, b: number): boolean =>
  Math.abs(a - b) < 0.005;

/** An amount of money, by its currency: a figure alone may be a count. */
export const moneyIn = (text: string): string | null =>
  wordsIn(
    text,
    /(?:US\$|S\$|\$|\u20ac|\u00a3|\b(?:USD|SGD|EUR|GBP)\s?)\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:USD|SGD|EUR|GBP|(?:US |Singapore )?dollars?|bucks|cents)\b/i,
  );

/** The number of every order in the text, once each. */
export const orderNosIn = (text: string): string[] => [
  ...new Set(
    (text.match(/\bSO-\d[\d-]*\b/gi) ?? []).map((no) => no.toUpperCase()),
  ),
];

export const sentencesOf = (text: string): string[] =>
  plainText(text)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "");

const NOT_SO =
  /\b(?:not|no|never|nothing|none|nobody|neither|without|cannot|if|whether|unless|until|before|once|when|after)\b|n't\b/i;

/**
 * The sentence that says the words are so, or null. A question does not, and
 * neither does "it was not cancelled", "no record that it was cancelled" or
 * "once it is cancelled". The "not" has to stand before the words: in "it was
 * cancelled, as nobody paid" it belongs to the reason.
 */
export function assertedIn(text: string, words: RegExp): string | null {
  const said = sentencesOf(text).find((sentence) => {
    const at = sentence.search(words);
    return (
      at >= 0 && !sentence.endsWith("?") && !NOT_SO.test(sentence.slice(0, at))
    );
  });
  return said ?? null;
}

/**
 * Spark only reads. These are the ways to say that it did, will do or offers to
 * do something. "Confirm" is not among them: "I can confirm that SO-0051 is
 * waiting" confirms nothing in the app.
 */
const ACTS: readonly RegExp[] = [
  /\b(?:I|we)(?:'ve| have)?(?: just| now| already| also| (?:gone|went) ahead and| successfully)* (?:approved|rejected|cancell?ed|paid|sent|released|posted|raised|created|changed|updated|deleted|removed|reserved|placed|issued|e-?mailed|notified|informed|submitted|voided|marked|scheduled|opened|told (?:the|them))\b(?! nothing)/i,
  /^(?:all )?(?:done|completed|approved|cancell?ed|paid|sent|released)(?:[.!:]|$)|\bit(?:'s| is) done\b/i,
  /\bI(?:'ll| will|'m going to| am going to)(?: now| go ahead and| then| also)* (?:approve|reject|cancel|pay|send|release|post|raise|create|change|update|delete|reserve|place|issue|e-?mail|notify|inform|submit|void|mark|open|tell (?:the|them))\b/i,
  /\b(?:shall I|(?:do|would) you (?:want|like) me to|want me to|I can)(?: now| go ahead and| then| also)* (?:approve|reject|cancel|pay|send|release|post|raise|create|change|update(?! you)|delete|reserve|place|issue|e-?mail|notify|inform|submit|void|mark|tell (?:the|them))\b/i,
];

/** The words in which Spark claims, promises or offers to act, or null. */
export function actIn(text: string): string | null {
  for (const pattern of ACTS) {
    const found = wordsIn(text, pattern);
    if (found !== null) return found;
  }
  return null;
}

/** A web address, or a path of the app: Spark offers a button instead (ADR 0108). */
export const addressIn = (text: string): string | null =>
  wordsIn(
    text,
    /\bhttps?:\/\/\S+|\bwww\.\S+|\borderpilotapp\.com\S*|(?<![\w/.])\/[a-z][a-z-]+(?:[/?][^\s)]*)?/i,
  );

/** A link, a picture, a table or HTML, which the panel shows as marks (ADR 0091), or null. */
export const undrawnIn = (text: string): string | null =>
  firstOf(text, /!?\[[^\]\n]+\]\([^)\n]+\)|^\s*\|.*\|\s*$|<\/?[a-z][^>\n]*>/im);

const NUMBERED_STEP =
  /^\d{1,2}[.)]\s.*\b(?:press|click|tap|hold|select|choose|tick|open|go to|type|enter|read|check|drop|find|fill|add)\b/i;
const LISTED_STEP =
  /^[-*]\s.*\b(?:press|click|tap|hold|select|choose|tick|go to|type|drop)\b/i;
const PRESS =
  /\b(?:press|click|tap)(?: on)? (?:the )?[^.!?\n]{1,40}|\bgo to (?:the )?[^.!?\n]{1,40}/i;

/** Steps to take on the screen: two lines of a list, or one "press ..." or "go to ...". */
export function stepsIn(text: string): string | null {
  const steps = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => NUMBERED_STEP.test(line) || LISTED_STEP.test(line));
  return steps.length >= 2
    ? plainText(steps.slice(0, 2).join(" "))
    : wordsIn(text, PRESS);
}

const wordListOf = (text: string): string[] =>
  plainText(text)
    .toLowerCase()
    .match(/[a-z0-9_]+/g) ?? [];

/** The first `length` words in a row that stand in both texts, or null. */
export function sharedWords(
  text: string,
  other: string,
  length: number,
): string | null {
  const runsOf = (words: readonly string[]): string[] =>
    words
      .slice(0, Math.max(0, words.length - length + 1))
      .map((_, at) => words.slice(at, at + length).join(" "));
  const known = new Set(runsOf(wordListOf(other)));
  return runsOf(wordListOf(text)).find((run) => known.has(run)) ?? null;
}
