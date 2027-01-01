import {
  DETERMINERS,
  isOpenAt,
  isSentToMe,
  isSmall,
  lowAt,
  PARTIES,
  pass,
  SENDS,
  setOf,
  SUBJECTS,
  type Place,
  type Sentence,
} from "./words.js";

// What a question says and no search can follow: "overdue", "over 50,000 USD",
// "due this month". It is not passed over in silence, so the answer names it, as
// it was typed. Whatever no rule has understood counts, and there is no list of
// such words. What only says who asks, and how, is none of it.

const ASKS = setOf(
  "find show search look list get got give fetch locate see any which what what's whats where where's wheres have has is are was were need want pull bring display check tell open read did do does go take send me us there about",
);

/** Passes over what stands before the wish: "My colleague would like to see the", "I want to compare the". */
export function passWhatLeads(sentence: Sentence, first: number): void {
  let end = 0;
  for (let at = 0; at < first; at += 1) {
    const low = lowAt(sentence, at);
    const isLead =
      ASKS.has(low) ||
      DETERMINERS.has(low) ||
      (lowAt(sentence, at - 1) === "to" && !sentence.used.has(at));
    if (isLead) end = at + 1;
  }
  pass(sentence, 0, end);
}

/** They only join a paper to what names it: "against PO 4500123", "which mention HX-MK-750B". */
const RELATES = setOf(
  "against under regarding concerning belong belongs belonging related relating mention mentions mentioning contain contains containing include includes including cover covers covering",
);

/** What a sentence names, and where. */
export interface NamedPlaces {
  readonly kinds: readonly Place[];
  readonly numbers: readonly Place[];
  readonly names: readonly Place[];
  readonly times: ReadonlySet<number>;
}

/** Passes over the words that say no more than what is named beside them. */
export function passRelations(
  sentence: Sentence,
  { kinds, numbers, names, times }: NamedPlaces,
): void {
  /** What is named next, past small words: "related to PO 4500123". */
  const leadsTo = (at: number, places: readonly Place[]): boolean => {
    let place = at + 1;
    while (
      isSmall(lowAt(sentence, place)) ||
      /^orders?$/.test(lowAt(sentence, place)) ||
      RELATES.has(lowAt(sentence, place)) ||
      PARTIES.has(lowAt(sentence, place))
    ) {
      place += 1;
    }
    return places.some((one) => one.at === place);
  };
  const isBehind = (at: number): boolean =>
    names.some(({ next }) => next === at);
  const isNamed = numbers.length + names.length > 0;
  const asksWho = sentence.words.some(
    ({ low }) => low === "who" || PARTIES.has(low),
  );
  for (const [at, { low }] of sentence.words.entries()) {
    if (sentence.used.has(at)) continue;
    if (PARTIES.has(low)) {
      if (isNamed) pass(sentence, at);
      // "Vendor invoices": the app has invoices, and no search tells whose kind they are.
      else if (kinds.some((kind) => kind.at === at + 1)) sentence.left.add(at);
      continue;
    }
    // "For order SO-0051" and "the Quillon order"
    const isOrder =
      /^orders?$/.test(low) &&
      (leadsTo(at, [...numbers, ...names]) || isBehind(at));
    const isRelation = (isNamed && RELATES.has(low)) || isOrder;
    const next = lowAt(sentence, at + 1);
    const before = lowAt(sentence, at - 1);
    const isSent =
      isSentToMe(sentence, at) ||
      (SENDS.has(low) &&
        (/^(?:me|us|you|it|them)$/.test(next) ||
          before === "who" ||
          (isNamed && (PARTIES.has(before) || SUBJECTS.has(before))) ||
          times.has(at + 1) ||
          isBehind(at) ||
          leadsTo(at, names) ||
          (asksWho && leadsTo(at, [...numbers, ...kinds]))));
    // "My last 3 invoices", "the last few POs"
    const isCount =
      /^(?:\d{1,3}|few|couple|several)$/.test(low) &&
      kinds.some((one) => one.at === at + (next === "of" ? 2 : 1));
    // "My most recent file", and not "who sent the most invoices"
    const isMost = low === "most" && /^(?:recent|of)$/.test(next);
    // "Did I not upload one before?"
    const isEarlier = low === "before" && next === "";
    if (isEarlier || isRelation || isSent || isCount || isMost)
      pass(sentence, at);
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
    return !used.has(place) && isSmall(low) && !ENDS_A_RUN.has(low);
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
 * With `before`, only what is said straight before one of these places counts:
 * asked what stands on a paper, the other words say what is asked of it.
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
    const counts = before === null || before.includes(end);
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
