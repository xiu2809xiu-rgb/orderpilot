import type { DocumentSearch } from "@orderpilot/shared";
import { setOf, type Word } from "./spark-mock-words.js";

// What the offline mock makes of "in December" and "from 1 to 15 March": the
// printed dates a question names, as the two days that find_documents takes. A
// model does this by itself, from the day that stands in the instructions.

/** The first and the last day that are meant. One alone leaves the other end open. */
export type PrintedDays = Pick<
  DocumentSearch,
  "documentDateFrom" | "documentDateTo"
>;

export interface DatesAsked {
  /** Null when none were named, and when these rules cannot place what was: "last quarter". */
  readonly days: PrintedDays | null;
  /** The words that speak of a time, by their places in the sentence. */
  readonly used: ReadonlySet<number>;
}

interface Span {
  readonly from: string;
  readonly to: string;
}
/** A time that was named, and the place of the word after it. */
interface Named extends Span {
  readonly next: number;
  /** The same time in another year, when none was said. */
  readonly inYear?: (year: number) => Span | null;
}

/** The day it is in Singapore, as Spark's instructions give it. */
export const todayIn = (instructions: string): string | null =>
  /\bToday is (\d{4}-\d{2}-\d{2})\b/.exec(instructions)?.[1] ?? null;

const pad = (value: number): string => String(value).padStart(2, "0");
const dayOf = (year: number, month: number, date: number): string =>
  `${String(year)}-${pad(month)}-${pad(date)}`;
const yearIn = (day: string): number => Number(day.slice(0, 4));
const monthIn = (day: string): number => Number(day.slice(5, 7));

function plusDays(day: string, days: number): string {
  const moved = new Date(`${day}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

const wholeYear = (year: number): Span => ({
  from: dayOf(year, 1, 1),
  to: dayOf(year, 12, 31),
});
const lastDateOf = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();
const wholeMonth = (year: number, month: number): Span => ({
  from: dayOf(year, month, 1),
  to: dayOf(year, month, lastDateOf(year, month)),
});
/** Null for a day that no calendar has, such as 31 November. */
function oneDay(year: number, month: number, date: number): Span | null {
  const real =
    month >= 1 && month <= 12 && date >= 1 && date <= lastDateOf(year, month);
  const day = dayOf(year, month, date);
  return real ? { from: day, to: day } : null;
}

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH =
  /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/;

const monthOf = (word: Word | undefined): number | null =>
  word !== undefined && MONTH.test(word.low)
    ? MONTHS.indexOf(word.low.slice(0, 3)) + 1
    : null;
const yearOf = (word: Word | undefined): number | null =>
  /^(?:19|20)\d{2}$/.test(word?.low ?? "") ? Number(word?.low) : null;
function dateOf(word: Word | undefined): number | null {
  const [, digits] = /^(\d{1,2})(?:st|nd|rd|th)?$/.exec(word?.low ?? "") ?? [];
  return digits === undefined ? null : Number(digits);
}

/** They say that a time follows. "May" and "march" are months only after one of them, or in "May's invoices". */
const BEFORE_A_TIME = setOf(
  "in of from for during dated on since until till before after between to and by this last -",
);
const ALSO_A_VERB = setOf("may march mar");

/** "December", "December 2025", "14 December", "14th of December 2026" and "December 14, 2026". */
function monthAt(
  words: readonly Word[],
  at: number,
  today: string,
): Named | null {
  const first = dateOf(words[at]);
  const of = words[at + 1]?.low === "of" ? 1 : 0;
  const place = first === null ? at : at + 1 + of;
  const month = monthOf(words[place]);
  if (month === null) return null;
  const second = first === null ? dateOf(words[place + 1]) : null;
  const after = place + (second === null ? 1 : 2);
  const date = first ?? second;
  const inYear = (one: number): Span | null =>
    date === null ? wholeMonth(one, month) : oneDay(one, month, date);
  const year = yearOf(words[after]);
  if (year !== null) {
    const span = inYear(year);
    return span && { ...span, next: after + 1 };
  }
  const led =
    BEFORE_A_TIME.has(words[at - 1]?.low ?? "") || words[place]?.owner !== null;
  if (date === null && !led && ALSO_A_VERB.has(words[place]?.low ?? "")) {
    return null;
  }
  // Without a year it is the latest one that has begun, as the instructions say.
  const now = inYear(yearIn(today));
  const span = now && now.from <= today ? now : inYear(yearIn(today) - 1);
  return span && { ...span, next: after, inYear };
}

/** "this week", "last month" and "last December", which is the latest one that is over. */
function turnAt(
  words: readonly Word[],
  at: number,
  today: string,
): Named | null {
  const which = words[at]?.low;
  if (which !== "this" && which !== "last") return null;
  const back = which === "last" ? 1 : 0;
  const next = at + 2;
  const [year, month] = [yearIn(today), monthIn(today)];
  const named = monthOf(words[at + 1]);
  if (named !== null && back === 1) {
    return { ...wholeMonth(month > named ? year : year - 1, named), next };
  }
  switch (words[at + 1]?.low) {
    case "year":
      return { ...wholeYear(year - back), next };
    case "month":
      return month === back
        ? { ...wholeMonth(year - 1, 12), next }
        : { ...wholeMonth(year, month - back), next };
    case "week": {
      const day = new Date(`${today}T00:00:00Z`).getUTCDay();
      const monday = plusDays(today, -((day + 6) % 7) - 7 * back);
      return { from: monday, to: plusDays(monday, 6), next };
    }
    default:
      return null;
  }
}

/** "2026-12-14", and "14/12/2026" with the date first, as in Singapore. */
function writtenDay(low: string): Span | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(low);
  if (iso !== null) {
    return oneDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }
  const local = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(low);
  return local === null
    ? null
    : oneDay(Number(local[3]), Number(local[2]), Number(local[1]));
}

function namedAt(
  words: readonly Word[],
  at: number,
  today: string,
): Named | null {
  const word = words[at];
  if (word === undefined) return null;
  const before = words[at - 1]?.low ?? "";
  const next = at + 1;
  const written = writtenDay(word.low);
  if (written !== null) return { ...written, next };
  const year = yearOf(word);
  if (year !== null) {
    // "invoices 2026" names a year, and "PO 2026" a number.
    const led = BEFORE_A_TIME.has(before) || before.endsWith("s");
    return led ? { ...wholeYear(year), next } : null;
  }
  if (word.low === "today" || word.low === "yesterday") {
    // "the invoices from today", and not "I need the invoice today". "Today's POs" may as well be those that came in.
    const led = /^(?:dated|from|of|to|until|till)$/.test(before);
    if (word.owner !== null || !led) return null;
    const day = word.low === "today" ? today : plusDays(today, -1);
    return { from: day, to: day, next };
  }
  return turnAt(words, at, today) ?? monthAt(words, at, today);
}

/** From one named time to another. An end without a year is the next one after the start. */
function between(first: Named, second: Named): PrintedDays | null {
  const inOrder = (one: Span | null, two: Span | null) =>
    one && two && one.from <= two.to
      ? { documentDateFrom: one.from, documentDateTo: two.to }
      : null;
  if (second.inYear !== undefined) {
    const begins = yearIn(first.from);
    return (
      inOrder(first, second.inYear(begins)) ??
      inOrder(first, second.inYear(begins + 1))
    );
  }
  if (first.inYear === undefined) return inOrder(first, second);
  // "October to December 2025": the year at the end counts for both.
  const ends = yearIn(second.to);
  return (
    inOrder(first.inYear(ends), second) ??
    inOrder(first.inYear(ends - 1), second)
  );
}

interface DaysAt {
  readonly days: PrintedDays;
  readonly next: number;
}

const OPENS_A_RANGE = setOf("between from dated in of for during");
const JOINS = setOf("to until till and & -");

/** Two times that are joined: "between 1 and 15 December", "October to December 2025". */
function rangeAt(
  words: readonly Word[],
  at: number,
  today: string,
): DaysAt | null {
  const start = OPENS_A_RANGE.has(words[at]?.low ?? "") ? at + 1 : at;
  const named = namedAt(words, start, today);
  const joint = named?.next ?? start + 1;
  if (!JOINS.has(words[joint]?.low ?? "")) return null;
  const second = namedAt(words, joint + 1, today);
  if (second === null) return null;
  // "1 to 15 December": the month is said once.
  const month = words.slice(joint + 2, second.next);
  const first =
    named ?? namedAt([...words.slice(start, start + 1), ...month], 0, today);
  const days = first && between(first, second);
  return days && { days, next: second.next };
}

/** One time with the word before it, which may leave an end open: "since November", "before 5 December". */
function spanAt(
  words: readonly Word[],
  at: number,
  today: string,
): DaysAt | null {
  const lead = words[at]?.low ?? "";
  const led = BEFORE_A_TIME.has(lead) && lead !== "this" && lead !== "last";
  const one = namedAt(words, led ? at + 1 : at, today);
  if (one === null) return null;
  const { from, to, next } = one;
  switch (lead) {
    case "since":
      return { days: { documentDateFrom: from }, next };
    case "after":
      return { days: { documentDateFrom: plusDays(to, 1) }, next };
    case "before":
      return { days: { documentDateTo: plusDays(from, -1) }, next };
    case "until":
    case "till":
    case "to":
    case "by":
      return { days: { documentDateTo: to }, next };
    default:
      return { days: { documentDateFrom: from, documentDateTo: to }, next };
  }
}

const SAYS_A_TIME =
  /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)?days?|weeks?|months?|quarters?|years?|q[1-4]|recently|lately|ago|spring|summer|autumn|winter|christmas)$/;

const speaksOfTime = (word: Word): boolean =>
  SAYS_A_TIME.test(word.low) ||
  (monthOf(word) !== null && !ALSO_A_VERB.has(word.low));

/** The printed dates that a sentence names. `today` is null when nobody said which day it is. */
export function datesIn(
  words: readonly Word[],
  today: string | null,
): DatesAsked {
  const places = [...words.keys()];
  const foundAt = (at: number): DaysAt | null =>
    today === null
      ? null
      : (rangeAt(words, at, today) ?? spanAt(words, at, today));
  for (const at of places) {
    const found = foundAt(at);
    if (found !== null) {
      return { days: found.days, used: new Set(places.slice(at, found.next)) };
    }
  }
  const spoken = words.flatMap((word, at) => (speaksOfTime(word) ? [at] : []));
  return { days: null, used: new Set(spoken) };
}
