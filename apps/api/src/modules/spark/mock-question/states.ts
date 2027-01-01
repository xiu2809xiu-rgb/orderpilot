import type { DocumentState } from "@orderpilot/shared";
import { lowAt, setOf, use, type Sentence } from "./words.js";

// How it stands with the papers that a question asks for, as the offline mock
// reads it: confirmed, or still to be checked. "I need the confirmed PO" and "the
// PO needs to be confirmed" hold the same two words and ask for the opposite, so
// it is the place of a word that counts. So it is with "not": where it does not
// turn round one of these words, no search can follow it, and the guide answers.

const DONE = /^(?:confirm|check|review)ed$/;
const UNDONE = /^un(?:confirm|check|review)ed$/;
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

/** What somebody checks comes behind it: "check the invoice", "checking on PO 4500123". */
const IS_CHECKED = setOf(
  "the a an my our your his her their this that these those if whether all every any each it them on up in of",
);

/** The state that one word of a check asks for. "Silent" is only what somebody does, and null says something else. */
function stateAt(
  sentence: Sentence,
  at: number,
): DocumentState | "silent" | null {
  const { words, used } = sentence;
  const low = lowAt(sentence, at);
  if (UNDONE.test(low)) return "needs_review";
  if (DONE.test(low)) {
    const toBe = before(sentence, at, (one) => /^(?:be|get)$/.test(one));
    if (toBe !== -1) return neededAt(sentence, toBe) ?? "needs_review";
    const not = before(sentence, at, (one) => IS_NOT.test(one));
    if (not === -1) return "confirmed";
    use(sentence, not);
    return "needs_review";
  }
  const next = lowAt(sentence, at + 1);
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

/** How the papers stand that are asked for. */
export interface StateAsked {
  /** One search for each: "which are still being read, and did any fail?" */
  readonly states: readonly DocumentState[];
  /** The state chooses the papers: "my unconfirmed PO", and not "what needs checking on my PO". */
  readonly chooses: boolean;
  /** It is asked how one paper stands, and the answer is on it: "Has PO 4500123 been confirmed?" */
  readonly stands: boolean;
}

/**
 * The states that are asked for. `starts` has the places of what is named. A
 * state straight before the second of them is only that one's, so it is left
 * over: "the packing list for the confirmed PO 4500123".
 */
export function stateIn(
  sentence: Sentence,
  starts: readonly number[],
  isOne: boolean,
): StateAsked {
  const { words, used, left } = sentence;
  const asks = /^(?:is|was|has|have|did)$/;
  const mayStand =
    isOne &&
    lowAt(sentence, 1) !== "there" &&
    !words.some(({ low }) => low === "got") &&
    // "PO 4500123, is it confirmed?"
    words.some(
      ({ low }, at) =>
        asks.test(low) && (at === 0 || lowAt(sentence, at + 1) === "it"),
    );
  const states = new Set<DocumentState>();
  let stands = false;
  let chooses = false;
  for (const [at, { low }] of words.entries()) {
    if (used.has(at)) continue;
    const led = lowAt(sentence, at - 1);
    const isReading = /^(?:being|still)$/.test(led);
    if (/^fail(?:s|ed)?$/.test(low)) {
      states.add("failed");
      use(sentence, at);
    } else if (isReading && /^(?:read|reading|process(?:ed|ing))$/.test(low)) {
      states.add("reading");
      use(sentence, at);
    } else if (mayStand && /^(?:read|ready)$/.test(low)) {
      stands = true;
      use(sentence, at);
    } else if (low === "read" && /^(?:be|been|is|are|was|were)$/.test(led)) {
      // "Which documents have been read?" asks for what no search can tell.
      left.add(at);
    }
    if (!DONE.test(low) && !UNDONE.test(low) && !TASK.test(low)) continue;
    const isBefore = starts.includes(at + 1);
    const isOfTheNext = isBefore && starts.some((start) => start < at);
    const state = isOfTheNext ? null : stateAt(sentence, at);
    if (state === null) continue;
    use(sentence, at);
    if (mayStand && !isBefore) stands = true;
    else if (state !== "silent") states.add(state);
    // "The invoice that needs checking", and not "what needs checking on it"
    const isClause = words
      .slice(1, at)
      .some((word) => /^(?:that|which)$/.test(word.low));
    chooses ||= isBefore || isClause || UNDONE.test(low);
  }
  // "Documents by status: confirmed"
  for (const [at, { low }] of words.entries()) {
    if (states.size > 0 && /^stat(?:e|us)$/.test(low)) use(sentence, at);
  }
  return { states: [...states], chooses, stands };
}

const TURNS_ROUND = setOf(
  "not no but without except excluding never neither nor none nothing nobody unless instead apart cannot cant dont doesnt didnt isnt arent wasnt werent hasnt havent wont",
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

/** "Don't we have an invoice?", "I cannot find it", "is it there or not?" and "but only those" deny nothing. */
function onlyAsks(sentence: Sentence, at: number): boolean {
  const { words, used } = sentence;
  const [low, next] = [lowAt(sentence, at), lowAt(sentence, at + 1)];
  switch (low) {
    case "but":
      return at === 0 || next === "only";
    case "instead":
      return next !== "of";
    case "no":
      return at === 0 && words[0]?.ends === true;
    case "not":
      if (next === "") return lowAt(sentence, at - 1) === "or";
      return next === "sure" || LOOKS.has(next);
    default:
      return (
        (/n't$|^cannot$/.test(low) && LOOKS.has(next)) ||
        (at === 0 && low.endsWith("n't") && (IS_ASKED.has(next) || used.has(1)))
      );
  }
}

/** Whether a "not", a "without" or a "but" is left that turns round what is asked. */
export const isTurnedRound = (sentence: Sentence): boolean =>
  sentence.words.some(
    (_, at) =>
      !sentence.used.has(at) &&
      turnsRound(sentence, at) &&
      !onlyAsks(sentence, at),
  );
