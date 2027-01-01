import type { PrintedDays, TimeAt } from "./dates.js";
import type { KindAt } from "./kinds.js";
import {
  isBehindFrom,
  isOpenAt,
  leaveOut,
  lowAt,
  PARTIES,
  SENDS,
  setOf,
  type Sentence,
} from "./words.js";

// What a time in a question is the time of, as the offline mock reads it. Only
// the date printed on a paper can be searched. "Due in January" and "paid in
// December" are no such dates, and neither is the day a paper came in.

/** What a question says of a time. */
export interface TimeAsked {
  readonly days: PrintedDays | null;
  /** What of it a search cannot follow, and the answer says. */
  readonly time: "none" | "unclear" | "upload-day";
}

type Meant = "printed" | "arrival" | "silent" | "other";

const ARRIVES = setOf(
  "arrive arrives arrived receive received came come coming upload uploaded added stored put",
);
/** Whether a word says that a paper came in. "Get me" and "have you got" say no such thing, and "we got" does. */
function saysArrival(sentence: Sentence, at: number): boolean {
  const low = lowAt(sentence, at);
  const isOurs = /^(?:i|we)$/.test(lowAt(sentence, at - 1));
  const before = lowAt(sentence, at - 2);
  if (low === "get") return isOurs && before === "did";
  if (low === "got") return isOurs && before !== "have";
  return ARRIVES.has(low);
}
/** What happens to an order, a payment or a check has a day of its own. */
const HAPPENS =
  /^(?:due|pay(?:s|ing|ment|able)?|paid|ship(?:s|ped|ping|ment)?|deliver(?:s|ed|y)?|cancel(?:s|led|ed)?|approved?|expir(?:e|es|ed|ing)|(?:un)?(?:check|confirm|review)(?:s|ed|ing|ation)?)$/;
const JUST_NOW = setOf("today yesterday morning afternoon evening tonight");

/** "Last week I confirmed a few POs": with nothing before it, a time is that of the verb behind it. */
function meantBehind(
  sentence: Sentence,
  { next }: TimeAt,
  kinds: readonly KindAt[],
): Meant {
  for (let at = next; at < sentence.words.length; at += 1) {
    if (kinds.some((kind) => kind.at === at)) break;
    if (saysArrival(sentence, at)) return "arrival";
    if (HAPPENS.test(lowAt(sentence, at))) return "other";
  }
  return "printed";
}

/** What the word nearest before a time makes of it, past names, numbers and small words. */
function meantBy(
  sentence: Sentence,
  time: TimeAt,
  kinds: readonly KindAt[],
  asides: ReadonlySet<number>,
): Meant {
  if (lowAt(sentence, time.at) === "dated") return "printed";
  if (time.at === 0) return meantBehind(sentence, time, kinds);
  const isJustNow = JUST_NOW.has(lowAt(sentence, time.next - 1));
  for (let at = time.at - 1; at >= 0; at -= 1) {
    const low = lowAt(sentence, at);
    if (/^dated?$/.test(low)) return "printed";
    if (asides.has(at)) return "silent";
    if (saysArrival(sentence, at)) return "arrival";
    if (kinds.some((kind) => kind.at === at)) return "printed";
    if (SENDS.has(low)) return isJustNow ? "arrival" : "printed";
    const isWhose =
      PARTIES.has(low) ||
      sentence.words[at]?.capital === true ||
      isBehindFrom(sentence, at);
    if (HAPPENS.test(low) || (isOpenAt(sentence, at) && !isWhose)) {
      return "other";
    }
  }
  return "printed";
}

const NOT_YET = setOf("tomorrow tonight");
/** "I need it by Friday" says until when somebody waits. */
const WANTS = setOf("need needs want wants send give get please");
const UNTIL_THEN = setOf("by before until till for");

/** Whether it only says how soon a paper is wanted: "I need it today", "send it to me by Friday". */
function isDeadline(
  sentence: Sentence,
  { at, next, days }: TimeAt,
  today: string | null,
): boolean {
  const [lead, last] = [lowAt(sentence, at), lowAt(sentence, next - 1)];
  if (NOT_YET.has(last)) return true;
  if (!sentence.words.some(({ low }) => WANTS.has(low))) return false;
  const ends = days?.documentDateTo ?? days?.documentDateFrom ?? "";
  const isToCome = days === null || (today !== null && ends >= today);
  const isSoon =
    JUST_NOW.has(last) &&
    last !== "yesterday" &&
    !/^(?:from|of|since)$/.test(lead);
  return isToCome && (isSoon || UNTIL_THEN.has(lead));
}

/** "Today's POs" came in today, and so did "my uploads from December" in December. */
function saysUploads(
  sentence: Sentence,
  { at, next }: TimeAt,
  kinds: readonly KindAt[],
): boolean {
  const last = sentence.words[next - 1];
  const isOwner = (last?.owner ?? null) !== null;
  const areUploads = kinds.some((kind) =>
    /^uploads$/.test(lowAt(sentence, kind.at)),
  );
  const isDated = [at - 1, at].some((one) =>
    /^dated?$/.test(lowAt(sentence, one)),
  );
  return (isOwner && JUST_NOW.has(last?.low ?? "")) || (areUploads && !isDated);
}

/** Sorts the times of a sentence. One that is no printed date is said in the answer, or is nothing that was asked. */
export function timeIn(
  sentence: Sentence,
  times: readonly TimeAt[],
  kinds: readonly KindAt[],
  asides: ReadonlySet<number>,
  today: string | null,
): TimeAsked {
  let days: PrintedDays | null = null;
  let isArrival = false;
  const unclear: TimeAt[] = [];
  for (const one of times) {
    const meant = saysUploads(sentence, one, kinds)
      ? "arrival"
      : meantBy(sentence, one, kinds, asides);
    if (meant === "silent") continue;
    if (meant === "other") leaveOut(sentence, [one]);
    else if (meant === "arrival") isArrival = true;
    else if (isDeadline(sentence, one, today)) continue;
    else if (one.days !== null && days === null) days = one.days;
    else if (one.days !== null) leaveOut(sentence, [one]);
    // "Any invoices from Quillon today?"
    else if (JUST_NOW.has(lowAt(sentence, one.next - 1))) isArrival = true;
    else unclear.push(one);
  }
  if (isArrival) return { days, time: "upload-day" };
  if (unclear.length === 0) return { days, time: "none" };
  if (days === null) return { days, time: "unclear" };
  leaveOut(sentence, unclear);
  return { days, time: "none" };
}
