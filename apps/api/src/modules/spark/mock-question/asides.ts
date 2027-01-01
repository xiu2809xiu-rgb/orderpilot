import type { KindAt } from "./kinds.js";
import { mayEndName } from "./names.js";
import {
  DETERMINERS,
  isSmall,
  lowAt,
  PARTIES,
  pass,
  setOf,
  SUBJECTS,
  type Sentence,
} from "./words.js";

// What people say around a wish for a paper: why they want it, for whom and by
// when. It names no paper and it is no condition, so the offline mock neither
// searches by it nor speaks of it. What it does not know for such words stays
// for the other rules, which look for it or name it in the answer.

const WHY = setOf("because cos coz bcos bcoz cause");
const AFTER_SO = setOf("that i we he she they it the my our");
const NOT_BEFORE_AS = setOf("such same well as soon far long");
const NOT_AFTER_AS = setOf("well of from at");
const AFTER_WHEN = setOf("i we you he she they possible ready free");
/** "Since the customer is waiting", and not "since the last shipment". */
const IS_A_CLAUSE = setOf(
  "is are was were has have had needs wants asked called can cannot will",
);

/** "Because the customer called", "so that I can answer", "as a PDF", "if you can". */
function saysWhy(sentence: Sentence, at: number): boolean {
  const [low, next] = [lowAt(sentence, at), lowAt(sentence, at + 1)];
  switch (low) {
    case "so":
      return AFTER_SO.has(next);
    case "as":
      return (
        !NOT_BEFORE_AS.has(lowAt(sentence, at - 1)) && !NOT_AFTER_AS.has(next)
      );
    case "since":
      return (
        SUBJECTS.has(next) ||
        sentence.words
          .slice(at + 1, at + 4)
          .some((word) => IS_A_CLAUSE.has(word.low))
      );
    case "if":
      // "Only if they are signed" and "if it is stamped" say which ones are meant.
      return !(
        lowAt(sentence, at - 1) === "only" ||
        (/^(?:it|they|these|those|this)$/.test(next) &&
          /^(?:is|are|was|were|has|have)$/.test(lowAt(sentence, at + 2)))
      );
    case "when":
    case "while":
    case "once":
      return AFTER_WHEN.has(next);
    case "in":
      return (
        next === "case" ||
        (next === "order" && lowAt(sentence, at + 2) === "to")
      );
    // "PO 4500123 or 4500124, not sure which"
    case "not":
      return next === "sure";
    case "no":
      return next === "idea";
    default:
      return WHY.has(low);
  }
}

const TASKS = setOf(
  "answer approve arrange attach book bring check clear close compare complete confirm copy discuss do email enter file finish forward get give hand have keep make match pack pass pay plan post prepare present print process put reconcile release reply review see send settle share ship show sign sort submit take tell translate update use verify",
);
const OF_A_CHECK = setOf("check confirm review");

/** "The PO from Quillon to compare the prices": behind a paper that is named, and not "POs to approve". */
function saysWhatFor(
  sentence: Sentence,
  at: number,
  kinds: readonly KindAt[],
): boolean {
  const { words, used } = sentence;
  const task = lowAt(sentence, at + 1);
  if (lowAt(sentence, at) !== "to" || !TASKS.has(task)) return false;
  // "Invoices from Quillon to check" are those that wait for it, and one paper is wanted to check something.
  const more = words.slice(at + 2).some(({ low }) => !isSmall(low));
  const areMany = kinds.some(({ many }) => many);
  if (OF_A_CHECK.has(task) && !more && areMany) return false;
  const isKind = kinds.some(({ next }) => next === at);
  const before = lowAt(sentence, at - 2);
  return (
    !isKind &&
    (used.has(at - 1) ||
      words[at - 1]?.capital === true ||
      /^(?:from|of|for)$/.test(before))
  );
}

const ASKS = setOf(
  "ask asks asked asking call called calls need needs needed request requested said says told waiting want wants wanted",
);

/** ", I need it signed" says which one is meant, and ", I need it today" only when. */
function saysWhichOne({ words }: Sentence, at: number): boolean {
  const said = words
    .slice(at, at + 5)
    .map(({ low }) => low)
    .join(" ");
  return /^(?:i|we) (?:need|want) (?:it|them) (?:\S+ly )?\S*[^e\s]ed\b/.test(
    said,
  );
}

/** ", I lost it" and ", we cannot find ours" name nothing that could be looked for. */
function saysWhatHappened({ words, used }: Sentence, at: number): boolean {
  return (
    words[at - 1]?.ends === true &&
    /^(?:i|we)$/.test(words[at]?.low ?? "") &&
    words
      .slice(at + 1)
      .every(
        ({ low, capital }, index) =>
          !used.has(at + 1 + index) &&
          !capital &&
          !/\d|^(?:un)?(?:check|confirm|review)/.test(low),
      )
  );
}

/**
 * ", Priya asked for it", "that the customer wants" and "my boss needs": whose
 * wish it is. "That still need a stamp" is a condition.
 */
function saysWhoAsks(
  sentence: Sentence,
  at: number,
  kinds: readonly KindAt[],
): boolean {
  const { words, used } = sentence;
  const low = lowAt(sentence, at);
  const isClause = /^(?:that|which)$/.test(low);
  const isBehindIt = used.has(at - 1) || words[at - 1]?.capital === true;
  // "Which invoices does my boss need?" asks for what nobody can look up.
  const isSubject =
    SUBJECTS.has(low) || DETERMINERS.has(low) || words[at]?.capital === true;
  if (!isClause && words[at - 1]?.ends !== true && !(isBehindIt && isSubject)) {
    return false;
  }
  const start = isClause ? at + 1 : at;
  const verb = words.findIndex(
    ({ low }, place) => place >= start && ASKS.has(low),
  );
  if (verb === -1) return false;
  const isSaid = (from: number, test: (low: string, at: number) => boolean) =>
    words.slice(from).some(({ low }, index) => test(low, from + index));
  const whoAsks = words
    .slice(start, verb)
    .some(({ low }) => SUBJECTS.has(low) || !isSmall(low));
  return (
    whoAsks &&
    !kinds.some((kind) => kind.at > start) &&
    !isSaid(start, (low) => /^(?:un)?(?:check|confirm|review)/.test(low)) &&
    !isSaid(verb, (low, place) => low === "to" && !used.has(place)) &&
    !isSaid(start, (low, place) => /\d/.test(low) && !used.has(place))
  );
}

/** Where the wish ends, from the first paper or number on: all that comes after it only says why. */
export function endOfWish(
  sentence: Sentence,
  kinds: readonly KindAt[],
  first: number,
): number {
  const { words, used } = sentence;
  const end = words.findIndex(
    (_, at) =>
      at > first &&
      !used.has(at) &&
      (saysWhy(sentence, at) ||
        saysWhatFor(sentence, at, kinds) ||
        (!saysWhichOne(sentence, at) &&
          (saysWhatHappened(sentence, at) ||
            saysWhoAsks(sentence, at, kinds)))),
  );
  return end === -1 ? words.length : end;
}

/** Said without an article, these are what a paper is for, and no company: "for customs". */
const PURPOSES = setOf(
  "accounts approval archive audit auditors comparison customs display files filing finance insurance internal later now payment records reference signature tax today tomorrow work",
);
/** What a paper can be for: "the packing list for the last shipment" says which one. */
const PAPERS_ARE_FOR = setOf(
  "order orders shipment shipments delivery deliveries consignment container containers goods item items product products project",
);
const ENDS_IT = setOf("from of dated that which who and or but because with -");
/** "By noon", "before lunch", "at 5pm". */
const CLOCK = setOf(
  "noon lunch lunchtime midday midnight eod cob close end dinner breakfast",
);
const isClock = (low: string): boolean =>
  CLOCK.has(low) ||
  /^\d{1,2}(?:[:.]\d{2})?(?:am|pm)$|^\d{1,2}:\d{2}$/.test(low);
const SOONEST = setOf("by before until till at around after during");
/** "Looking for the contract" says what is wanted, and not what for. */
const TAKES_FOR = setOf("look looking search searching ask asked asking");

/** The place after the words that "for the meeting tomorrow" goes on with, or `at` when it is no such thing. */
function endOfAside(
  sentence: Sentence,
  at: number,
  times: ReadonlySet<number>,
): number {
  const { words, used } = sentence;
  const low = (place: number) => lowAt(sentence, place);
  const isFor = low(at) === "for" && !TAKES_FOR.has(low(at - 1));
  if (!isFor && !SOONEST.has(low(at))) return at;
  let start = at + 1;
  while (DETERMINERS.has(low(start))) start += 1;
  let end = start;
  // "For Finance" and "by EOD", and not "for Finance Solutions Ltd".
  const isPurposeAt = (place: number): boolean =>
    (PURPOSES.has(low(place)) || isClock(low(place))) &&
    words[place + 1]?.capital !== true;
  const goesOn = (): boolean => {
    const word = words[end];
    return (
      word !== undefined &&
      (!used.has(end) || times.has(end)) &&
      (!word.capital || isPurposeAt(end)) &&
      !(ENDS_IT.has(word.low) && !times.has(end)) &&
      (end === start || words[end - 1]?.ends !== true)
    );
  };
  while (goesOn()) end += 1;
  const run = words.slice(start, end).map((word) => word.low);
  const [first = ""] = run;
  // "For the amended PO 4500123" and "for our customer Quillon" lead to what is named.
  const leads =
    used.has(end) && !times.has(end) && words[end - 1]?.ends !== true;
  const isParty =
    run.length > 0 &&
    run.every((one) => PARTIES.has(one)) &&
    words[end]?.capital === true;
  if (run.length === 0 || leads || isParty) return at;
  if (run.some((one) => PAPERS_ARE_FOR.has(one))) return at;
  if (run.length > 1 && run.some((one) => PARTIES.has(one))) return at;
  if (!isFor) {
    return isClock(first) || (start > at + 1 && !isSmall(first)) ? end : at;
  }
  const isPurpose =
    PURPOSES.has(first) || /(?:ing|[st]ion)$/.test(run.at(-1) ?? "");
  return start > at + 1 || isPurpose ? end : at;
}

/** Marks what says for what, or by when, a paper is wanted: "for the meeting", "by noon". */
export function asidesIn(
  sentence: Sentence,
  times: ReadonlySet<number>,
): ReadonlySet<number> {
  const asides = new Set<number>();
  for (const at of sentence.words.keys()) {
    if (sentence.used.has(at) || asides.has(at)) continue;
    // "Waiting for the bank" and "ready for shipping" are said of the paper.
    const before = lowAt(sentence, at - 1);
    const isSaidOfIt =
      at > 0 &&
      !sentence.used.has(at - 1) &&
      !isSmall(before) &&
      sentence.words[at - 1]?.capital !== true &&
      !mayEndName(sentence, at);
    if (isSaidOfIt) continue;
    const end = endOfAside(sentence, at, times);
    for (let place = at; place < end; place += 1) asides.add(place);
  }
  for (const at of asides) pass(sentence, at);
  return asides;
}
