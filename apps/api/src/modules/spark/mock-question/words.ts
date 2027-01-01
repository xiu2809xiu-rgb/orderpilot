import { meantBy } from "./spelling.js";

// A question as the offline mock reads it: its sentences, and their words.

/** One word of a question. */
export interface Word {
  /** As it was typed, without the marks around it. */
  readonly typed: string;
  /** As the rules compare it: in lower case, as it is meant ("cant", "invocie"), without the dots of "P.O." or the 's of an owner. */
  readonly low: string;
  /** "Quillon" in "Quillon's", or null. */
  readonly owner: string | null;
  /** A comma or another mark after it ends what it belongs to. A dot does not, and no brackets of its own: "(Pvt) Ltd." */
  readonly ends: boolean;
  /** Written with a capital, which tells nothing in a sentence that has no small letter at all. */
  readonly capital: boolean;
}

/** They go on with the sentence before them: "Show me the POs. Only those from Quillon." */
const GOES_ON = /[.!?]\s+(?=(?:but|except|not|only|without)\b)/giu;
/** "PO No. 4500123", "P.O. 4500123" and "Quillon Pte. Ltd." have dots that end no sentence. */
const BETWEEN_SENTENCES =
  /(?<=[!?])\s+|(?<=\.)(?<!(?<!\p{L})(?:\p{L}|no|nr|num|ref|inv|approx|pte|pvt|ltd|co|corp|inc|llc|sdn|bhd|mr|mrs|ms|dr|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.)\s+(?![\d#])|\n+/iu;
const ONCE_MORE = /\b(?:(?:once|one) more(?: time)?|any ?more)\b/giu;

export const sentencesOf = (question: string): readonly string[] =>
  question
    .replace(GOES_ON, ", ")
    .replace(ONCE_MORE, "again")
    .split(BETWEEN_SENTENCES)
    .filter((sentence) => sentence !== "");

/** "Quillon , I lost it": a comma belongs to the word before it. */
const MARK_APART = /\s+(?=[,;:?!]+(?:\s|$))/g;
/** "Invoice#88020" is two words. "PO#4500123" stays one, as such a number is written. */
const SIGN_BETWEEN =
  /(?<![^\s("'])(?!p[./]?o[./]?#)(\p{L}[\p{L}./]*)#(?=\d)/giu;
/** "Packing-list" and "purchase-order" are the two words that they join. */
const IN_ONE_WORD =
  /\b(purchase|packing|air|bill|of)-?(?=(?:orders?|lists?|slips?|waybills?|of-|lading)\b)/giu;
const MARKS_BEFORE = /^["'`#([{\u2018\u201c]+/;
const MARKS_AFTER = /["'`)\]},;:.?!#\u2019\u201d]+$/;
const ENDS_A_PHRASE = /[),;:?!]/;
const IN_BRACKETS = /^\([^()]+\)\.?$/;

/** Letters with a dot or a slash after each: "P.O.", "B/L", and "B/Ls". */
const ABBREVIATION = /^(?:\p{L}[./])+\p{L}s?$/u;
const DASH = /^[-\u2013\u2014]+$/;
const OWNER = /^(.+)['\u2019]s$/iu;
/** "FIND THE QUILLON INVOICES" has no small letter, so its capitals tell nothing. In two words alone they may. */
const shouts = (sentence: string): boolean =>
  !/\p{Ll}/u.test(sentence) && (sentence.match(/\p{L}{3,}/gu) ?? []).length > 2;

export function wordsOf(sentence: string): readonly Word[] {
  const allCapitals = shouts(sentence);
  const pieces = sentence
    .replace(MARK_APART, "")
    .replace(SIGN_BETWEEN, "$1 ")
    .replace(IN_ONE_WORD, "$1 ")
    .split(/\s+/);
  return pieces.flatMap((piece) => {
    if (/^[+/]$/.test(piece) || DASH.test(piece)) {
      const low = DASH.test(piece) ? "-" : meantBy(piece);
      return [{ typed: piece, low, owner: null, ends: false, capital: false }];
    }
    const started = piece.replace(MARKS_BEFORE, "");
    const typed = started.replace(MARKS_AFTER, "");
    if (typed === "") return [];
    const after = started.slice(typed.length);
    const owner = OWNER.exec(typed)?.[1] ?? null;
    const low = (owner ?? typed).toLowerCase().replaceAll("\u2019", "'");
    return [
      {
        typed,
        low: ABBREVIATION.test(low) ? low.replace(/[./]/g, "") : meantBy(low),
        owner,
        ends: ENDS_A_PHRASE.test(after) && !IN_BRACKETS.test(piece),
        capital: !allCapitals && /^\p{Lu}/u.test(typed),
      },
    ];
  });
}

/** The words of a sentence, and what the rules have made of them so far. */
export interface Sentence {
  readonly words: readonly Word[];
  /** The places of those that a rule has understood. */
  readonly used: Set<number>;
  /** The places of those that only say who asks, how, or why. */
  readonly silent: Set<number>;
  /** The places of those that say what no search can follow, with the small words among them: "due in January". */
  readonly left: Set<number>;
}

export const sentenceOf = (words: readonly Word[]): Sentence => ({
  words,
  used: new Set(),
  silent: new Set(),
  left: new Set(),
});

/** The word at a place, as the rules compare it, and "" where there is none. */
export const lowAt = ({ words }: Pick<Sentence, "words">, at: number): string =>
  words[at]?.low ?? "";

/** Marks the words from one place up to another as understood. */
export function use({ used }: Sentence, from: number, to = from + 1): void {
  for (let at = from; at < to; at += 1) used.add(at);
}

/** Marks them as words that an answer has nothing to say of. */
export function pass({ silent }: Sentence, from: number, to = from + 1): void {
  for (let at = from; at < to; at += 1) silent.add(at);
}

/** Where something stands in a sentence, and where the word after it does. */
export interface Place {
  readonly at: number;
  readonly next: number;
}

/** Marks what is named and not searched for, so that the answer says so. */
export function leaveOut({ left }: Sentence, places: readonly Place[]): void {
  for (const { at, next } of places) {
    for (let place = at; place < next; place += 1) left.add(place);
  }
}

export const setOf = (words: string): ReadonlySet<string> =>
  new Set(words.split(" "));

/** What stands before a thing that is meant: "the", "my", "every". */
export const DETERMINERS = setOf(
  "the a an any all some every each another my our your his her their its this that these those",
);
export const SUBJECTS = setOf("i we he she they you it somebody someone");
/** What a company is to us, which says no more than its name does. */
export const PARTIES = setOf(
  "customer customers vendor vendors supplier suppliers buyer buyers client clients company",
);
/** How a paper comes to somebody. */
export const SENDS = setOf("send sends sent emailed mailed forwarded shared");
/** "Email me the invoice" asks to see it, and tells nobody to send anything. */
export const isSentToMe = (sentence: Sentence, at: number): boolean =>
  /^(?:send|e?-?mail|forward|print)$/.test(lowAt(sentence, at)) &&
  /^(?:me|us)$/.test(lowAt(sentence, at + 1));

/**
 * The small words of a question. They name nothing and they narrow nothing, so
 * an answer is silent on them. "Not" and "but" are none of them: they turn round
 * what is asked. Nor is any word that says more of a paper than that it is there.
 */
const SMALL = setOf(
  "a an the this that these those all any some every each both either my our mine ours own your his her their i'd i'm i've i'll we'd we're we've we'll i we you me us it it's its they them he she one ones is are was were be been being am do does did have has had having can could may might will would shall should must in on at of for from by with to into onto about as and or plus via per yes what what's which who who's whom whose where where's when why how many much two three four five there there's here now still so far already yet ever also too only just even well please pls plz kindly thanks thank thx cheers hi hey hello dear spark ok okay then than find finding show showing search searching look looking looks list listing get getting got give giving fetch locate see seeing view need needs needed want wants wanted like pull bring display tell know known wonder wondering say says saying read summarise summarize summary stand stands think believe remember hope help let lets let's sure maybe perhaps actually really exactly exact right quick quickly urgently asap soon possible possibly immediately again back copy copies uploaded upload added stored put came come comes coming arrive arrives arrived receive receives received receiving issued made raised written drawn system orderpilot latest last newest recent recently new number numbers nr part parts called named dated date exist exists existing available around up tab together else instead cannot can't couldn't don't didn't haven't anywhere somewhere inside previously somebody someone anybody anyone everybody everyone & -",
);
export const isSmall = (low: string): boolean => SMALL.has(low);

/** A word that no rule has understood yet, and that is none of the small ones. */
export const isOpenAt = (
  { words, used, silent }: Sentence,
  at: number,
): boolean => {
  const word = words[at];
  return (
    word !== undefined && !used.has(at) && !silent.has(at) && !isSmall(word.low)
  );
};

/** Whether an open word stands where people write a company in small letters: "invoices from quillon trading". */
export function isBehindFrom(sentence: Sentence, at: number): boolean {
  let start = at;
  const isOneMore = (place: number): boolean =>
    isOpenAt(sentence, place) && sentence.words[place]?.capital !== true;
  while (isOneMore(start - 1)) start -= 1;
  return /^(?:from|of|for|by)$/.test(lowAt(sentence, start - 1));
}
