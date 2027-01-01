import { endOfWish } from "./asides.js";
import { timesIn, type TimeAt } from "./dates.js";
import { kindsIn, type KindAt } from "./kinds.js";
import { numbersIn, type NumberAt } from "./numbers.js";
import {
  lowAt,
  sentenceOf,
  use,
  wordsOf,
  type Sentence,
  type Word,
} from "./words.js";

// What a sentence names, as the offline mock reads it: papers, numbers and
// times, and the part of it that says what is wanted.

/** What a sentence names, read before anything is made of it. */
export interface Read {
  readonly sentence: Sentence;
  readonly times: readonly TimeAt[];
  readonly page: number | undefined;
  readonly numbers: readonly NumberAt[];
  readonly kinds: readonly KindAt[];
  /** What stands behind "but only" is meant for all that was named before it. */
  readonly only?: { readonly at: number; readonly kinds: readonly KindAt[] };
}

/** "page 2", when the page of a paper is asked for. */
function pageIn(sentence: Sentence): number | undefined {
  const at = sentence.words.findIndex(
    ({ low }, place) =>
      low === "page" && /^[1-9]\d{0,3}$/.test(lowAt(sentence, place + 1)),
  );
  if (at === -1) return undefined;
  use(sentence, at, at + 2);
  return Number(lowAt(sentence, at + 1));
}

function readOf(words: readonly Word[], today: string | null): Read {
  const sentence = sentenceOf(words);
  const times = timesIn(words, today);
  for (const { at, next } of times) use(sentence, at, next);
  const page = pageIn(sentence);
  const numbers = numbersIn(sentence);
  return { sentence, times, page, numbers, kinds: kindsIn(sentence) };
}

/** "The papers of Quillon, but only the invoices": of what was named before, no kind is meant but this one. */
function onlyOf(read: Read): Read {
  const { sentence, kinds } = read;
  const but = sentence.words.findIndex(
    ({ low }, at) =>
      low === "but" && /^(?:only|just)$/.test(lowAt(sentence, at + 1)),
  );
  if (but === -1) return read;
  use(sentence, but, but + 2);
  const meant = kinds.filter(({ at }) => at > but);
  return meant.length === 0
    ? read
    : { ...read, only: { at: but, kinds: meant } };
}

/**
 * The part of a sentence that says what is wanted. It ends where somebody goes on
 * to say why: "the PO from Quillon, because the customer called".
 */
export function wishOf(text: string, today: string | null): Read {
  const whole = readOf(wordsOf(text), today);
  const { sentence, numbers, kinds } = whole;
  const { words } = sentence;
  const first = Math.min(...[...numbers, ...kinds].map(({ at }) => at));
  const end = endOfWish(sentence, kinds, first);
  return onlyOf(
    end < words.length ? readOf(words.slice(0, end), today) : whole,
  );
}
