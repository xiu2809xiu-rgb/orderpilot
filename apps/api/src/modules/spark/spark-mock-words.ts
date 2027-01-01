// A question as the offline mock reads it: its sentences, and their words.

/** One word of a question. */
export interface Word {
  /** As it was typed, without the marks around it. */
  readonly typed: string;
  /** As the rules compare it: in lower case, without the dots of an abbreviation ("P.O.") or the 's of an owner. */
  readonly low: string;
  /** "Quillon" in "Quillon's", or null. */
  readonly owner: string | null;
  /** A comma or another mark after it ends what it belongs to. A dot does not, and no brackets of its own: "(Pvt) Ltd." */
  readonly ends: boolean;
}

/**
 * A dot ends a sentence only after a longer word or a digit: "PO No. 4500123"
 * and "Quillon Pte. Ltd." are not two sentences.
 */
const BETWEEN_SENTENCES = /(?<=[!?])\s+|(?<=(?:\p{L}{4}|\d)\.)\s+|\n+/u;

export const sentencesOf = (question: string): readonly string[] =>
  question.split(BETWEEN_SENTENCES).filter((sentence) => sentence !== "");

const MARKS_BEFORE = /^["'`#([{\u2018\u201c]+/;
const MARKS_AFTER = /["'`)\]},;:.?!\u2019\u201d]+$/;
const ENDS_A_PHRASE = /[),;:?!]/;
const IN_BRACKETS = /^\([^()]+\)\.?$/;

/** Letters with a dot or a slash after each: "P.O.", "B/L", and "B/Ls". */
const ABBREVIATION = /^(?:\p{L}[./])+\p{L}s?$/u;
const DASH = /^[-\u2013\u2014]+$/;
const OWNER = /^(.+)['\u2019]s$/iu;

export function wordsOf(sentence: string): readonly Word[] {
  return sentence.split(/\s+/).flatMap((piece) => {
    if (DASH.test(piece)) {
      return [{ typed: "-", low: "-", owner: null, ends: false }];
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
        low: ABBREVIATION.test(low) ? low.replace(/[./]/g, "") : low,
        owner,
        ends: ENDS_A_PHRASE.test(after) && !IN_BRACKETS.test(piece),
      },
    ];
  });
}

export const isCapitalised = ({ typed }: Word): boolean =>
  /^\p{Lu}/u.test(typed);

/** The words of a sentence, and the places of those that a rule has understood. */
export interface Sentence {
  readonly words: readonly Word[];
  readonly used: Set<number>;
}

export const setOf = (words: string): ReadonlySet<string> =>
  new Set(words.split(" "));

/** The small words of a question. They name nothing, and they narrow nothing. */
const KNOWN = setOf(
  "a an the this that these those all any some every each both my our mine ours own your i i'd i'm i've we'd we're we've like we you me us it its they them he she one ones is are was were be been being am do does did have has had can could may might will would shall should must in on at of for from by with to into about as and or but not no yes what which who whose whom where when why how many much two three four five there here now still so far already yet ever also only just please pls kindly thanks thank hi hey hello spark ok okay then find show search look looking list get got give fetch locate see need needs want pull bring display tell open read check say says summarise summarize summary stand stands uploaded upload sent added stored put came come system orderpilot latest last newest recent most new customer customers vendor vendors supplier suppliers buyer buyers client clients company companies number numbers nr part parts called named dated & -",
);
export const isKnown = (low: string): boolean => KNOWN.has(low);
