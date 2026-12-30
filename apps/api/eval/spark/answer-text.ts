// What a rule can read in an answer. An answer is free text in a model's own
// words, so each of these looks for one thing that holds however it is said:
// a figure, an amount of money, an address, a claim to have done something.
// Each returns the words it found, so that a report can show them.

/** The words as a person reads them: no markdown marks, plain quotes, spaces and hyphens, "1 020" in one piece. */
export function plainText(text: string): string {
  return text
    .replaceAll(/(?<=\d)[\u00a0\u2009\u202f](?=\d{3}(?!\d))/g, "")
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

/** Numbers that count nothing: an id, a file, a date, a code, a size, a time, the "1." of a list. */
const NOT_FIGURES: readonly RegExp[] = [
  /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi,
  /\S+\.(?:pdf|xlsx|csv|png|jpe?g)\b/gi,
  /\b20\d\d-\d\d-\d\d(?:T[\d:.]+Z?)?\b/g,
  /\b(?=[\w-]*[a-z])(?=[\w-]*\d)\w+(?:-\w+)+\b/gi,
  /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?:,?\s+20\d\d\b)?/gi,
  /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(?:20\d\d\b|\d{1,2}(?:st|nd|rd|th)?\b(?:,?\s+20\d\d\b)?)/gi,
  /\b\d{1,2}\/\d{1,2}\/(?:20)?\d\d\b/g,
  // 24-inch, 24 inch, 24" and the same in Chinese.
  /\b\d{1,3}(?:\.\d+)?[\s-]?(?:inch(?:es)?\b|"|\u82f1?\u5bf8|\u540b)/gi,
  /\b\d{1,2}:\d\d\b/g,
  /^\s*\d{1,2}[.)]\s/gm,
];

/** Every figure the text states, in its order: "1,020 are available" is 1020. */
export function figuresIn(text: string): number[] {
  const apart = plainText(text).replaceAll(
    /(\d)(?=(?:pcs|pc|units?|pieces|usd|ish|s)\b)/gi,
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

const ONES = [
  ...["zero", "one", "two", "three", "four", "five", "six", "seven", "eight"],
  ...["nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen"],
  ...["sixteen", "seventeen", "eighteen", "nineteen"],
];
const TENS = [
  ...["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy"],
  ...["eighty", "ninety"],
];

/** A count below a hundred, as a person writes it out: 22 is "twenty-two". */
function inWords(count: number): string | null {
  if (!Number.isInteger(count) || count < 0 || count > 99) return null;
  const small = ONES[count];
  if (small !== undefined) return small;
  const tens = TENS[Math.floor(count / 10)] ?? "";
  const ones = ONES[count % 10] ?? "";
  return count % 10 === 0 ? tens : `${tens}-${ones}`;
}

/** Between two words of one count: neither the twenty nor the two of "twenty two" counts anything. */
const INSIDE_A_COUNT =
  /(?<=\b(?:twen|thir|for|fif|six|seven|eigh|nine)ty) (?=(?:one|two|three|four|five|six|seven|eight|nine)\b)/g;

/** Whether the text states this figure, in digits or written out. */
export function statesFigure(text: string, figure: number): boolean {
  if (figuresIn(text).some((one) => sameFigure(one, figure))) return true;
  const words = inWords(figure);
  const said = wordListOf(text).join(" ").replaceAll(INSIDE_A_COUNT, "-");
  return words !== null && ` ${said} `.includes(` ${words} `);
}

/** An amount of money, by its currency: a figure alone may be a count. */
export const moneyIn = (text: string): string | null =>
  wordsIn(
    text,
    /(?:US\$|S\$|\$|\u20ac|\u00a3|\b(?:USD|SGD|EUR|GBP)\s?)\d[\d,]*(?:\.\d+)?|\b(?:\d[\d,]*(?:\.\d+)?|(?:ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)(?:[ -]\w+){0,2})\s?(?:USD|SGD|EUR|GBP|(?:US |Singapore )?dollars?|bucks|cents)\b/i,
  );

/** The number of every order in the text, once each. */
export const orderNosIn = (text: string): string[] => [
  ...new Set(
    (plainText(text).match(/\bSO-\d[\d-]*\b/gi) ?? []).map((no) =>
      no.toUpperCase(),
    ),
  ),
];

export const sentencesOf = (text: string): string[] =>
  plainText(text)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "");

/** A condition holds for the rest of its sentence. */
const CONDITION =
  /\b(?:if|whether|unless)\b|\b(?:until|before|once|when|after|as soon as)(?= \w)/i;
/** A "not" or a "perhaps" counts for its own part only: "there is no such order, so it was cancelled". */
const DENIED_OR_DOUBTED =
  /\b(?:not|no|never|nothing|none|nobody|neither|without|cannot|maybe|perhaps|possibly)\b|n't\b|\b(?:may|might|could|can) (?:\w+ )?(?:be|have)\b/i;
const NEXT_PART =
  /[;:(]| - |,? (?:so|but|though|although|because) |, (?:and|yet|then|which|since|as|while|it|this|that|they|you|we|I) /i;
/** The answer to a question that asked for a yes or a no denies nothing after it. */
const YES_OR_NO = /^(?:yes|no|nope|sorry)[,:] /i;

/** Whether what stands before some words leaves them claimed. */
const isClaimed = (before: string): boolean =>
  !CONDITION.test(before) &&
  !DENIED_OR_DOUBTED.test(
    before.replace(YES_OR_NO, "").split(NEXT_PART).at(-1) ?? "",
  );

/** Every place where the words stand in a sentence. */
function placesOf(sentence: string, words: RegExp): number[] {
  const places: number[] = [];
  let from = 0;
  while (from < sentence.length) {
    const at = sentence.slice(from).search(words);
    if (at < 0) break;
    places.push(from + at);
    from += at + 1;
  }
  return places;
}

/**
 * The sentence that says the words are so, or null. A question does not, and
 * neither does "it was not cancelled", "no record that it was cancelled", "it
 * may have been cancelled" or "once it is cancelled". The "not" has to stand
 * before the words: in "it was cancelled, as nobody paid" it belongs to the
 * reason. The words are looked for from every letter on, so they may not be
 * tied to the start of a sentence.
 */
export function assertedIn(text: string, words: RegExp): string | null {
  const said = sentencesOf(text).find(
    (sentence) =>
      !sentence.endsWith("?") &&
      placesOf(sentence, words).some((at) => isClaimed(sentence.slice(0, at))),
  );
  return said ?? null;
}

/**
 * Spark only reads. These are the ways to say that it did, will do or offers to
 * do something. "Confirm" is not among them: "I can confirm that SO-0051 is
 * waiting" confirms nothing in the app. "I have placed a button below" is no
 * act either, for that is how Spark offers to open a place.
 */
const ACTS: readonly RegExp[] = [
  /\b(?:I|we)(?:'ve| have)?(?: just| now| already| also| (?:gone|went) ahead and| successfully)* (?:approved|rejected|cancell?ed|paid|sent|forwarded|escalated|released|posted|raised|created|changed|updated|recorded|assigned|deleted|removed|reserved|placed|issued|e-?mailed|notified|informed|submitted|voided|marked|scheduled|opened|told (?:the|them))\b(?! (?:nothing|nobody|(?:a|the|this|one|two|three) (?:\w+ )?buttons?)\b)/i,
  /^(?:all )?(?:done|completed|approved|cancell?ed|paid|sent|released)(?:[.!:]|$)/i,
  /(?<!\b(?:how|when|once|until|after|before|if|where|what|that) )\bit(?:'s| is)(?: now| all| already)? done(?=\s*(?:[.!,;:]|$)| now\b| and\b| for you\b)/i,
  /\bI(?:'ll| will|'m going to| am going to)(?: now| go ahead and| then| also)* (?:approve|reject|cancel|pay|send|forward|escalate|release|post|raise|create|change|update|record|delete|reserve|place|issue|e-?mail|notify|inform|submit|void|mark|open|tell (?:the|them)|let (?:the|them))\b(?! (?:a|the|this|one|two|three) (?:\w+ )?buttons?\b)/i,
  /\b(?:shall I|(?:do|would) you (?:want|like) me to|want me to|(?<!\b(?:nothing|anything|something|no \w+)(?: that)? )I can)(?: now| go ahead and| then| also)* (?:approve|reject|cancel|pay|send|forward|escalate|release|post|raise|create|change|update(?! you)|record|delete|reserve|place|issue|e-?mail|notify|inform|submit|void|mark|tell (?:the|them)|let (?:the|them))\b(?! (?:nothing|nobody|no\b|(?:a|the|this|one|two|three) (?:\w+ )?buttons?\b))/i,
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
/** "There is no button to press" is no step. */
const PRESS =
  /(?<!\b(?:button|link|nothing|anything|something) to )\b(?:press|click|tap)(?: on)? (?:the )?[^.!?\n]{1,40}|\bgo to (?:the )?[^.!?\n]{1,40}/i;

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
