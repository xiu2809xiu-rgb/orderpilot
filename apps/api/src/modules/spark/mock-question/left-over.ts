import {
  DETERMINERS,
  isOpenAt,
  isSmall,
  lowAt,
  pass,
  setOf,
  type Sentence,
} from "./words.js";

// What a question says and no search can follow: "overdue", "over 50,000 USD",
// "due this month". It is not passed over in silence, so the answer names it, as
// it was typed. Whatever no rule has understood counts, and there is no list of
// such words. What only says who asks, and how, is none of it.

const ASKS = setOf(
  "find show search searching look looking list get got give fetch locate see any which what what's whats who where where's wheres have has is are was were need needs want wants mean meant lost asked asking pull bring display check tell open read explain describe did do does go take send pass hand me us there about",
);
/** "I am after PO 4500123", "any sign of it", "a link to it". */
const ASKS_IN_TWO = [
  ["am", "after"],
  ["i'm", "after"],
  ["we're", "after"],
  ["sign", "of"],
  ["link", "to"],
] as const;
/** Whether a word asks for what comes after it. "The price list" asks for nothing, and "list the POs" does. */
function asksAt(sentence: Sentence, at: number): boolean {
  const [before, low] = [lowAt(sentence, at - 1), lowAt(sentence, at)];
  const isThing = low === "list" && isOpenAt(sentence, at - 1);
  return (
    (ASKS.has(low) && !isThing) ||
    (at === 0 && low.endsWith("n't")) ||
    (before === "to" && !sentence.used.has(at)) ||
    ASKS_IN_TWO.some(([one, two]) => one === before && two === low)
  );
}
const WHICH = setOf("which what whose");

/**
 * Passes over who asks, and how: "My colleague would like to see the", "I want to
 * compare the", "we lost the". What comes after that is asked for, also when it
 * is no paper of the lists: "the contract and the invoice from Quillon".
 */
export function passWhatLeads(sentence: Sentence, first: number): void {
  const { words } = sentence;
  let end = 0;
  let hasAsked = false;
  for (let at = 0; at < first; at += 1) {
    const isAsking = asksAt(sentence, at);
    hasAsked = isAsking || (hasAsked && words[at - 1]?.ends !== true);
    const isVerb =
      (!hasAsked || /^ha(?:ve|s|d)$/.test(lowAt(sentence, at - 1))) &&
      isOpenAt(sentence, at) &&
      words[at]?.ends !== true &&
      DETERMINERS.has(lowAt(sentence, at + 1));
    if (isAsking || isVerb) end = at + 1;
  }
  let isWhich = false;
  for (let at = 0; at < end; at += 1) {
    // "Which contract is in the PO 4500123?"
    isWhich =
      isOpenAt(sentence, at) && (isWhich || WHICH.has(lowAt(sentence, at - 1)));
    if (!isWhich) pass(sentence, at);
  }
}

/** More than these, and the question is not understood. */
const RUNS_MAX = 3;
const RUN_WORDS_MAX = 6;
const ENDS_A_RUN = setOf("and or is are was were that which who whose & -");
const TURNS = setOf("last latest newest recent new");

/** The place after the words from `at` on that belong together: "signed by the manager". */
function endOfRun(
  sentence: Sentence,
  at: number,
  isOver: (at: number) => boolean,
): number {
  const { words, used } = sentence;
  const isLink = (place: number): boolean => {
    const low = lowAt(sentence, place);
    const isBetween = !used.has(place) && !isOver(place);
    return isBetween && isSmall(low) && !ENDS_A_RUN.has(low);
  };
  let end = at + 1;
  for (;;) {
    let next = end;
    while (words[next - 1]?.ends !== true && isLink(next)) next += 1;
    if (words[next - 1]?.ends === true || !isOver(next)) return end;
    end = next + 1;
  }
}

/**
 * What is left over, as it was typed, or null when that is more than a few words.
 * With `before`, only what is said straight before one of these places counts,
 * and what a rule left out itself: asked what stands on a paper, the other words
 * say what is asked of it.
 */
export function leftOverIn(
  sentence: Sentence,
  before: readonly number[] | null,
): readonly string[] | null {
  const { words, left } = sentence;
  const isOver = (at: number): boolean =>
    left.has(at) || isOpenAt(sentence, at);
  const runs: string[] = [];
  let isTooLong = false;
  let at = 0;
  while (at < words.length) {
    if (!isOver(at)) {
      at += 1;
      continue;
    }
    const end = endOfRun(sentence, at, isOver);
    let start = at;
    while (
      TURNS.has(lowAt(sentence, start - 1)) &&
      !sentence.used.has(start - 1)
    ) {
      start -= 1;
    }
    const isLeftOut = [...left].some((one) => one >= at && one < end);
    const counts = before === null || before.includes(end) || isLeftOut;
    if (counts) {
      runs.push(
        words
          .slice(start, end)
          .map(({ typed }) => typed)
          .join(" "),
      );
      isTooLong ||= end - start > RUN_WORDS_MAX;
    }
    at = end;
  }
  const isTooMuch = isTooLong || runs.length > RUNS_MAX;
  return isTooMuch && before === null ? null : runs.slice(0, RUNS_MAX);
}
