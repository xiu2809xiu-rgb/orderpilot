import type { DocumentState } from "@orderpilot/shared";
import {
  joinBetween,
  JOINS,
  lowAt,
  pass,
  setOf,
  use,
  type Place,
  type Sentence,
} from "./words.js";

// How it stands with the papers that a question asks for, as the offline mock
// reads it: confirmed, or still to be checked. "I need the confirmed PO" and "the
// PO needs to be confirmed" hold the same two words and ask for the opposite, so
// it is the place of a word that counts. So it is with "not": where it does not
// turn round one of these words, no search can follow it, and the guide answers.

const DONE = /^(?:confirm|check|review)ed$/;
const UNDONE = /^un(?:confirm|check|review)ed$/;
const IS_STATE = /^(?:un)?(?:confirm|check|review)ed$/;
const TASK = /^(?:check|confirm|review)(?:s|ing|ation)?$/;

const NEEDED = setOf(
  "need needs needing needed want wants should must wait waits waiting await awaits awaiting require requires requiring pending outstanding still left yet",
);
/** They may stand between a word and what it says: "not yet been confirmed", "need to be checked". */
const BETWEEN = setOf(
  "yet been be being get got have has had already i me we us you they it to for a the my our your any some more still do does did is are was were also just",
);
const IS_NOT = /^(?:not|cannot|\p{L}+n't)$/u;

/** The nearest place before `at` that the test takes, with nothing but small words between, or -1. */
function before(
  sentence: Sentence,
  at: number,
  test: (low: string) => boolean,
): number {
  for (let place = at - 1; place >= 0; place -= 1) {
    if (test(lowAt(sentence, place))) return place;
    if (!BETWEEN.has(lowAt(sentence, place))) break;
  }
  return -1;
}

/** What a need of a check says: "need checking", and "no longer need to be checked". */
function neededAt(sentence: Sentence, at: number): DocumentState | null {
  const need = before(sentence, at, (low) => NEEDED.has(low));
  if (need === -1) return null;
  use(sentence, need);
  const isPast =
    lowAt(sentence, need - 1) === "longer" &&
    /^(?:no|not)$/.test(lowAt(sentence, need - 2));
  const not = isPast
    ? need - 2
    : before(sentence, need, (low) => IS_NOT.test(low));
  if (not === -1) return "needs_review";
  use(sentence, not, need);
  return "confirmed";
}

const WISHES = setOf("need needs want wants get like");
const ENDS_A_WISH = setOf(
  "show find see give send look that which who is are was were has have had",
);

/**
 * "I need the PO confirmed" wants it done, and some say so of the confirmed one.
 * So it is no filter, and the answer says that it was left out.
 */
function isWantedDone(
  sentence: Sentence,
  at: number,
  named: readonly Place[],
): boolean {
  const isIt = /^(?:it|them|this|that|these|those)$/.test(
    lowAt(sentence, at - 1),
  );
  const isBehind =
    sentence.words[at - 1]?.ends !== true &&
    (isIt || named.some(({ next }) => next === at));
  let place = at - (isIt ? 2 : 1);
  while (place >= 0 && !ENDS_A_WISH.has(lowAt(sentence, place))) {
    if (isBehind && WISHES.has(lowAt(sentence, place))) return true;
    place -= 1;
  }
  return false;
}

/** Whether a word of a check stands in a clause of its own: "the PO that still needs checking". */
function isInClause(sentence: Sentence, at: number): boolean {
  let place = at - 1;
  while (
    BETWEEN.has(lowAt(sentence, place)) ||
    NEEDED.has(lowAt(sentence, place)) ||
    IS_NOT.test(lowAt(sentence, place))
  ) {
    place -= 1;
  }
  return /^(?:that|which)$/.test(lowAt(sentence, place));
}

/** What somebody checks comes behind it: "check the invoice", "checking on PO 4500123". */
const IS_CHECKED = setOf(
  "the a an my our your his her their this that these those if whether all every any each it them on up in of",
);

/**
 * "Has to be properly checked" and "still has to get confirmed". "Get me the
 * confirmed POs" asks for the opposite, so nothing else may stand between, and
 * so does "get confirmed POs". The place of that word, or -1.
 */
function toBeBefore(
  sentence: Sentence,
  at: number,
  isOfAPaper: boolean,
): number {
  let place = at - 1;
  while (/^(?:still|also|been|\p{L}+ly)$/u.test(lowAt(sentence, place))) {
    place -= 1;
  }
  const isToBe =
    lowAt(sentence, place) === "be" && lowAt(sentence, place - 1) === "to";
  const isOne = isToBe || /^(?:be|get)$/.test(lowAt(sentence, place));
  return isOne && (isToBe || !isOfAPaper) ? place : -1;
}

/** The state that one word of a check asks for. "Silent" is only what somebody does, and null says something else. */
function stateAt(
  sentence: Sentence,
  at: number,
  named: readonly Place[],
): DocumentState | "silent" | null {
  const { words, used } = sentence;
  const low = lowAt(sentence, at);
  if (UNDONE.test(low)) return "needs_review";
  if (DONE.test(low)) {
    /** Whether a paper comes next, with only such words before it. */
    const leadsToOne = (mayStand: (low: string) => boolean): boolean => {
      let place = at + 1;
      const isOne = (): boolean => named.some((one) => one.at === place);
      while (
        !isOne() &&
        (used.has(place) || mayStand(lowAt(sentence, place)))
      ) {
        place += 1;
      }
      return isOne();
    };
    // "I need Quillon's confirmed December POs", and not "I need the PO confirmed"
    const isBefore = words[at]?.ends !== true && leadsToOne(() => false);
    const toBe = toBeBefore(sentence, at, isBefore);
    if (toBe !== -1) return neededAt(sentence, toBe) ?? "needs_review";
    const not = before(sentence, at, (one) => IS_NOT.test(one));
    if (not !== -1) {
      use(sentence, not);
      return "needs_review";
    }
    // "Which POs still need confirmed?", and neither "I need confirmed POs" nor
    // "I need confirmed and unconfirmed POs"
    const isNeed = /^need(?:s|ing)?$/.test(lowAt(sentence, at - 1));
    if (isNeed && !leadsToOne((one) => JOINS.has(one) || IS_STATE.test(one))) {
      return "needs_review";
    }
    return !isBefore && isWantedDone(sentence, at, named) ? null : "confirmed";
  }
  const next = lowAt(sentence, at + 1);
  // "I think we have it. Can you check?"
  if (lowAt(sentence, at - 1) === "you") return "silent";
  const isDone =
    words[at]?.ends !== true &&
    (IS_CHECKED.has(next) ||
      used.has(at + 1) ||
      words[at + 1]?.capital === true);
  // "I need to check the invoice", but "which need checking in December".
  const isOwnWord = /(?:ing|ation)$/.test(low) && next !== "of";
  if (isDone && !isOwnWord) return "silent";
  if (/^(?:needed|required|pending|outstanding)$/.test(next)) {
    use(sentence, at + 1);
    return "needs_review";
  }
  const needed = neededAt(sentence, at);
  if (needed !== null || isDone) return needed ?? "silent";
  // "Which PO havent confirm yet"
  const not = before(sentence, at, (one) =>
    /^(?:not|ha(?:ve|s)n't)$/.test(one),
  );
  if (not !== -1) {
    use(sentence, not);
    return "needs_review";
  }
  // "Documents to check", "POs for review" and "invoices in review" wait for it.
  return /^(?:to|for|in)$/.test(lowAt(sentence, at - 1))
    ? "needs_review"
    : null;
}

/**
 * "Confirmed or not" chooses none of them, and in "is it confirmed or not?" the
 * last two words add nothing. Returns whether the word at `at` is such a one.
 */
function isEitherOne(sentence: Sentence, at: number): boolean {
  const isOrNot =
    lowAt(sentence, at + 1) === "or" && lowAt(sentence, at + 2) === "not";
  if (!isOrNot) return false;
  const isAsked =
    /^(?:is|are|was|were|has|have)$/.test(lowAt(sentence, 0)) ||
    /^(?:is|are|was|were|been|be)$/.test(lowAt(sentence, at - 1));
  use(sentence, at + (isAsked ? 1 : 0), at + 3);
  if (!isAsked && lowAt(sentence, at - 1) === "whether") use(sentence, at - 1);
  return !isAsked;
}

/** A state that papers are asked for by. */
export interface StateAt extends Place {
  readonly state: DocumentState;
}

/**
 * "Who confirmed it?" and "when was it checked?" ask for what no search tells.
 * "Who has the confirmed PO?", "Quillon's confirmed PO" and "the one that is
 * confirmed" say which is meant. The place of that word, or -1.
 */
function whoOrWhen(
  { words }: Sentence,
  at: number,
  named: readonly Place[],
): number {
  const lowOf = (place: number): string => words[place]?.low ?? "";
  const saysWhich =
    /^(?:the|an?|my|our|any)$/.test(lowOf(at - 1)) ||
    (named.some(({ next }) => next === at) &&
      named.some((one) => one.at === at + 1));
  let place = saysWhich ? -1 : at - 1;
  while (
    place >= 0 &&
    words[place]?.ends !== true &&
    !/^(?:that|which)$/.test(lowOf(place))
  ) {
    if (/^(?:who|when)$/.test(lowOf(place))) return place;
    place -= 1;
  }
  return -1;
}

/** How the papers stand that are asked for. */
export interface StateAsked {
  /** One search for each: "which are still being read, and did any fail?" */
  readonly states: readonly StateAt[];
  /** The state chooses the papers: "my unconfirmed PO", and not "what needs checking on my PO". */
  readonly chooses: boolean;
  /** It is asked how one paper stands, and the answer is on it: "Has PO 4500123 been confirmed?" */
  readonly stands: boolean;
}

/**
 * The states that are asked for. `named` has the papers, numbers and companies.
 * A state that is said of what a paper belongs to is not the paper's own, so it
 * is left over: "the packing list for the confirmed PO 4500123".
 */
export function stateIn(
  sentence: Sentence,
  named: readonly Place[],
  {
    kinds,
    isOne,
    isNarrowed,
  }: { kinds: readonly Place[]; isOne: boolean; isNarrowed: boolean },
): StateAsked {
  const { words, used, left } = sentence;
  const asks = /^(?:is|are|was|were|has|have|did)(?:n't)?$/;
  const mayStand =
    isOne &&
    lowAt(sentence, 1) !== "there" &&
    !words.some(({ low }) => low === "got") &&
    // "PO 4500123, is it confirmed?"
    words.some(
      ({ low }, at) =>
        asks.test(low) &&
        (at === 0 || /^(?:it|they)$/.test(lowAt(sentence, at + 1))),
    );
  const states: StateAt[] = [];
  const add = (at: number, state: DocumentState): void => {
    states.push({ at, next: at + 1, state });
  };
  let stands = false;
  let chooses = false;
  for (const [at, { low }] of words.entries()) {
    if (used.has(at)) continue;
    const led = lowAt(sentence, at - 1);
    const isReading = /^(?:being|still)$/.test(led);
    if (/^fail(?:s|ed)?$/.test(low)) {
      add(at, "failed");
      use(sentence, at);
    } else if (isReading && /^(?:read|reading|process(?:ed|ing))$/.test(low)) {
      add(at, "reading");
      use(sentence, at);
    } else if (mayStand && /^(?:read|ready)$/.test(low)) {
      stands = true;
      use(sentence, at);
    } else if (low === "read" && /^(?:be|been|is|are|was|were)$/.test(led)) {
      // "Which documents have been read?" asks for what no search can tell.
      left.add(at);
    }
    if (!DONE.test(low) && !UNDONE.test(low) && !TASK.test(low)) continue;
    if (isEitherOne(sentence, at)) continue;
    const asked = DONE.test(low) ? whoOrWhen(sentence, at, named) : -1;
    if (asked !== -1) {
      if (isNarrowed) left.add(asked).add(at);
      continue;
    }
    const isBefore = named.some((one) => one.at === at + 1);
    // "I uploaded the confirmed PO" names one paper.
    const paper = kinds.findLast(
      (one) => one.at < at && lowAt(sentence, one.at) !== "uploaded",
    );
    const isOfTheNext =
      isBefore &&
      paper !== undefined &&
      joinBetween(sentence, paper.next, at) === -1;
    const state = isOfTheNext ? null : stateAt(sentence, at, named);
    if (state === null) {
      // With a number or a company beside it, the rest can be searched for.
      if (isNarrowed && DONE.test(low)) left.add(at);
      continue;
    }
    use(sentence, at);
    if (mayStand && !isBefore && !isInClause(sentence, at)) stands = true;
    else if (state !== "silent") add(at, state);
    // "The invoice that needs checking", and not "what needs checking on it"
    const isClause = words
      .slice(1, at)
      .some((word) => /^(?:that|which)$/.test(word.low));
    chooses ||= isBefore || isClause || UNDONE.test(low);
  }
  for (const [at, { low, ends }] of words.entries()) {
    // "Documents by status: confirmed"
    if (states.length > 0 && /^stat(?:e|us)$/.test(low)) use(sentence, at);
    // "Is there an invoice or not?"
    const isLast = ends || at === words.length - 1;
    const isOrNot = low === "not" && lowAt(sentence, at - 1) === "or";
    if (isOrNot && isLast) use(sentence, at - 1, at + 1);
  }
  return { states, chooses, stands };
}

const TURNS_ROUND = setOf(
  "not no but without except excluding besides aside never neither nor none nothing nobody unless instead apart cannot cant dont doesnt didnt isnt arent wasnt werent hasnt havent wont",
);
const turnsRound = (sentence: Sentence, at: number): boolean => {
  const low = lowAt(sentence, at);
  return (
    TURNS_ROUND.has(low) ||
    low.endsWith("n't") ||
    (low === "than" && /^(?:other|rather)$/.test(lowAt(sentence, at - 1)))
  );
};
const IS_ASKED = setOf(
  "i we you there it the this that these those my our any",
);
const LOOKS = setOf("find found see seen locate get got receive received seem");

/** "Cannot find", "can't see", "don't see". */
const isMissedAt = (sentence: Sentence, at: number): boolean =>
  /n't$|^cannot$/.test(lowAt(sentence, at)) &&
  LOOKS.has(lowAt(sentence, at + 1));

/** "Don't we have an invoice?", "I cannot find it", "is it there or not?" and "I sent it but can't find it" deny nothing. */
function onlyAsks(sentence: Sentence, at: number): boolean {
  const { words, used } = sentence;
  const [low, next] = [lowAt(sentence, at), lowAt(sentence, at + 1)];
  switch (low) {
    case "but":
      return (
        at === 0 || isMissedAt(sentence, at + (/^(?:i|we)$/.test(next) ? 2 : 1))
      );
    case "instead":
      return next !== "of";
    case "no":
      return (
        next === "idea" ||
        (at === 0 && (words[0]?.ends === true || /^(?:i|we|sorry)$/.test(next)))
      );
    case "not":
      return next === "sure" || LOOKS.has(next);
    default:
      return (
        isMissedAt(sentence, at) ||
        (at === 0 && low.endsWith("n't") && (IS_ASKED.has(next) || used.has(1)))
      );
  }
}

/** Whether a "not", a "without" or a "but" is left that turns round what is asked. One that does not says nothing. */
export const isTurnedRound = (sentence: Sentence): boolean =>
  sentence.words.some((_, at) => {
    if (sentence.used.has(at) || !turnsRound(sentence, at)) return false;
    const denies = !onlyAsks(sentence, at);
    if (!denies) pass(sentence, at);
    return denies;
  });
