import type { DocumentSearch } from "@orderpilot/shared";
import { lowAt, setOf, type Word } from "./words.js";

// What the offline mock makes of "in December" and "from 1 to 15 March": the
// times a question names, each as the two days that find_documents takes. A
// model does this by itself, from the day that stands in the instructions.
// What each of them is the time of, a printed date or something else, is for
// times.ts to say.

/** The first and the last day that are meant. One alone leaves the other end open. */
export type PrintedDays = Pick<
  DocumentSearch,
  "documentDateFrom" | "documentDateTo"
>;

/** A time that a sentence names, with the word that leads to it: "in December", "last quarter". */
export interface TimeAt {
  /** Null when these rules cannot place it. */
  readonly days: PrintedDays | null;
  readonly at: number;
  readonly next: number;
}

interface Span {
  readonly from: string;
  readonly to: string;
}
/** A time that was placed, and the place of the word after it. */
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
const daysUntil = (day: string, today: string): number =>
  (Date.parse(day) - Date.parse(today)) / 86_400_000;

const wholeYear = (year: number): Span => ({
  from: dayOf(year, 1, 1),
  to: dayOf(year, 12, 31),
});
const lastDateOf = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();
/** A month, or one date of it. Null for a day that no calendar has, such as 31 November. */
function daysOf(year: number, month: number, date: number | null): Span | null {
  if (month < 1 || month > 12) return null;
  const last = lastDateOf(year, month);
  if (date === null) {
    return { from: dayOf(year, month, 1), to: dayOf(year, month, last) };
  }
  const day = dayOf(year, month, date);
  return date >= 1 && date <= last ? { from: day, to: day } : null;
}

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH =
  /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/;

const monthOf = (low: string): number | null =>
  MONTH.test(low) ? MONTHS.indexOf(low.slice(0, 3)) + 1 : null;
const yearOf = (low: string): number | null =>
  /^(?:19|20)\d{2}$/.test(low) ? Number(low) : null;
function dateOf(low: string): number | null {
  const [, digits] = /^(\d{1,2})(?:st|nd|rd|th)?$/.exec(low) ?? [];
  return digits === undefined ? null : Number(digits);
}

/** They say that a time follows. "May" and "march" are months only after one of them, or in "May's invoices". */
const BEFORE_A_TIME = setOf(
  "in of from for during dated on since until till before after between to and by this last within -",
);
const ALSO_A_VERB = setOf("may march mar");

/** Without a year it is the latest one that has begun, as the instructions say. */
function latest(
  inYear: (year: number) => Span | null,
  today: string,
): Span | null {
  const now = inYear(yearIn(today));
  return now !== null && now.from <= today ? now : inYear(yearIn(today) - 1);
}

/** "Who may upload" and "may file" are verbs. */
const PAPERS =
  /^(?:invoices?|p[oi]s?|proformas?|packing|documents?|docs?|uploads|papers?|files|awbs?|bills?)$/;
const HAS_A_NUMBER =
  /^packing list$|\b(?:p[oi]|invoice|proforma|awb|lading|document|order|item|part|no|nr|num|number)$/;
/** "The 2026 invoices", "our 5/12 POs" and "the May invoices" tell a date, "PO 2026 invoice" a number, and "3-4 invoices" how many. */
function isOfPapers(words: readonly Word[], at: number): boolean {
  const low = (place: number) => lowAt({ words }, place);
  return (
    PAPERS.test(low(at + 1)) &&
    !HAS_A_NUMBER.test(`${low(at - 2)} ${low(at - 1)}`) &&
    !/^\d+-\d+$/.test(low(at))
  );
}

/** "2025", "last year" and "of this year" behind a month, with the place after it. */
function yearAt(
  words: readonly Word[],
  at: number,
  today: string,
): { readonly year: number; readonly next: number } | null {
  const low = (place: number) => lowAt({ words }, place);
  const start = low(at) === "of" ? at + 1 : at;
  const year = yearOf(low(start));
  if (year !== null) return { year, next: start + 1 };
  const which = low(start + 1) === "year" ? low(start) : "";
  if (which !== "this" && which !== "last") return null;
  const back = which === "last" ? 1 : 0;
  return { year: yearIn(today) - back, next: start + 2 };
}

/** "December", "December 2025", "14 December last year", "14th of December 26" and "December 14, 2026". */
function monthAt(
  words: readonly Word[],
  at: number,
  today: string,
): Named | null {
  const low = (place: number) => lowAt({ words }, place);
  const first = dateOf(low(at));
  const of = low(at + 1) === "of" ? 1 : 0;
  const place = first === null ? at : at + 1 + of;
  const month = monthOf(low(place));
  if (month === null) return null;
  const second = first === null ? dateOf(low(place + 1)) : null;
  const after = place + (second === null ? 1 : 2);
  const date = first ?? second;
  const inYear = (year: number): Span | null => daysOf(year, month, date);
  const short = first !== null && /^[23]\d$/.test(low(after));
  const told = short
    ? { year: 2000 + Number(low(after)), next: after + 1 }
    : yearAt(words, after, today);
  if (told !== null) {
    const span = inYear(told.year);
    return span && { ...span, next: told.next };
  }
  const led =
    BEFORE_A_TIME.has(low(at - 1)) ||
    (words[place]?.owner ?? null) !== null ||
    isOfPapers(words, place);
  if (date === null && !led && ALSO_A_VERB.has(low(place))) return null;
  const span = latest(inYear, today);
  return span && { ...span, next: after, inYear };
}

/** "this week", "last month" and "last December", which is the latest one that is over. */
function turnAt(
  words: readonly Word[],
  at: number,
  today: string,
): Named | null {
  const which = lowAt({ words }, at);
  if (which !== "this" && which !== "last") return null;
  const back = which === "last" ? 1 : 0;
  const next = at + 2;
  const [year, month] = [yearIn(today), monthIn(today)];
  const turned = lowAt({ words }, at + 1);
  const named = monthOf(turned);
  if (named !== null && back === 1) {
    const span = daysOf(month > named ? year : year - 1, named, null);
    return span && { ...span, next };
  }
  switch (turned) {
    case "year":
      return { ...wholeYear(year - back), next };
    case "month": {
      const span =
        month === back
          ? daysOf(year - 1, 12, null)
          : daysOf(year, month - back, null);
      return span && { ...span, next };
    }
    case "week": {
      const day = new Date(`${today}T00:00:00Z`).getUTCDay();
      const monday = plusDays(today, -((day + 6) % 7) - 7 * back);
      return { from: monday, to: plusDays(monday, 6), next };
    }
    default:
      return null;
  }
}

const inFull = (year: string): number =>
  Number(year) + (year.length === 2 ? 2000 : 0);
/** "12" and "dec" in a date of one word. "INV-0001" has no month. */
const monthOfPart = (part: string): number =>
  /^\d+$/.test(part) ? Number(part) : (monthOf(part) ?? 0);

/** A date in one word, the day before the month, as in Singapore: "14/12/2026", "2.12.26", "12-Dec-2026", "12/2026" and "2026-12-14". */
function writtenDay(low: string): Span | null {
  const iso = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(low);
  if (iso !== null) {
    const date = iso[3] === undefined ? null : Number(iso[3]);
    return daysOf(Number(iso[1]), Number(iso[2]), date);
  }
  const [, date, month = "", year = ""] =
    /^(?:(\d{1,2})[/.-])?(\d{1,2}|[a-z]{3,9})[/.-]((?:19|20)?\d{2})$/.exec(
      low,
    ) ?? [];
  // "12/26" alone is as well a day and a month as a month and a year.
  return date === undefined && year.length === 2 && !MONTH.test(month)
    ? null
    : daysOf(
        inFull(year),
        monthOfPart(month),
        date === undefined ? null : Number(date),
      );
}

/** "2/12" and "2-Dec": a day without its year. */
function shortDay(low: string): ((year: number) => Span | null) | null {
  const [, date, month = ""] =
    /^(\d{1,2})[/.-](\d{1,2}|[a-z]{3,9})$/.exec(low) ?? [];
  const named = monthOfPart(month);
  return date === undefined
    ? null
    : (year) => daysOf(year, named, Number(date));
}

/** One time that can be placed, in one word or several. */
function namedAt(
  words: readonly Word[],
  at: number,
  today: string,
): Named | null {
  const word = words[at];
  if (word === undefined) return null;
  const { low, owner } = word;
  const before = lowAt({ words }, at - 1);
  const next = at + 1;
  // "Invoices 2026" names a year and "invoices 2/12" a day, and "PO 2026" a number.
  const led =
    BEFORE_A_TIME.has(before) ||
    /[a-z]s$/.test(before) ||
    isOfPapers(words, at);
  const day = shortDay(low);
  if (led && day !== null) {
    const span = latest(day, today);
    if (span !== null) return { ...span, next, inYear: day };
  }
  const written = writtenDay(low);
  const isWhole = /^\d+\D\d+\D\d+$|[a-z]/.test(low);
  if (written !== null && (led || isWhole)) return { ...written, next };
  const year = yearOf(low);
  if (year !== null) return led ? { ...wholeYear(year), next } : null;
  if (low === "today" || low === "yesterday") {
    // "the invoices from today", and not "I need the invoice today". "Today's POs" may as well be those that came in.
    const isOfIt =
      /^(?:dated|from|of|to|until|till|issued|made|raised|drawn|written)$/;
    if (owner !== null || !isOfIt.test(before)) return null;
    const one = low === "today" ? today : plusDays(today, -1);
    return { from: one, to: one, next };
  }
  return turnAt(words, at, today) ?? monthAt(words, at, today);
}

/** One named time and another, in this order. An end without a year is the next one after the start. */
function inTurn(first: Named, second: Named): readonly [Span, Span] | null {
  const inOrder = (
    one: Span | null,
    two: Span | null,
  ): readonly [Span, Span] | null =>
    one && two && one.from <= two.to ? [one, two] : null;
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

const OPENS_A_RANGE = setOf("between from dated in of for during on");
const JOINS = setOf("to until till and & -");

/**
 * Two times that are joined: "between 1 and 15 December", "October to December
 * 2025". "October and December" cannot be placed: nobody asked for November.
 */
function rangeAt(
  words: readonly Word[],
  at: number,
  today: string,
): TimeAt | null {
  const low = (place: number) => lowAt({ words }, place);
  const start = OPENS_A_RANGE.has(low(at)) ? at + 1 : at;
  const named = namedAt(words, start, today);
  const joint = named?.next ?? start + 1;
  const second = JOINS.has(low(joint))
    ? namedAt(words, joint + 1, today)
    : null;
  if (second === null) return null;
  // "1 to 15 December": the month is said once.
  const month = words.slice(joint + 2, second.next);
  const first =
    named ?? namedAt([...words.slice(start, start + 1), ...month], 0, today);
  const both = first && inTurn(first, second);
  if (both === null) return null;
  const [{ from, to: firstEnds }, { from: thenBegins, to }] = both;
  const isSpan =
    !/^(?:and|&)$/.test(low(joint)) ||
    low(at) === "between" ||
    plusDays(firstEnds, 1) >= thenBegins;
  const days = { documentDateFrom: from, documentDateTo: to };
  return { days: isSpan ? days : null, at, next: second.next };
}

/** Up to a day whose year was not said, the nearest one is meant: on 20 December, "until 31 December" is still to come. */
function nearest(named: Named, today: string): Span {
  const coming = named.inYear?.(yearIn(named.from) + 1) ?? null;
  const far = ({ to }: Span): number => Math.abs(daysUntil(to, today));
  return coming !== null && far(coming) < far(named) ? coming : named;
}

/** "From October until now" and "since May to date" end today or later, and so does "from October on". */
const UNTIL_NOW = /^(?:until|till|up to|to) (?:now|date)\b/;
function endsNow(words: readonly Word[], at: number, lead: string): number {
  const said = [0, 1, 2].map((one) => lowAt({ words }, at + one));
  const [now = ""] = UNTIL_NOW.exec(said.join(" ")) ?? [];
  if (now !== "") return at + now.split(" ").length;
  return lead === "from" && /^(?:on|onwards?)$/.test(said[0] ?? "")
    ? at + 1
    : at;
}

/** One time with the word before it, which may leave an end open: "since November", "before 5 December", "from 5 December on". */
function spanAt(
  words: readonly Word[],
  at: number,
  today: string,
): TimeAt | null {
  const low = (place: number) => lowAt({ words }, place);
  const isUpTo = low(at) === "up" && low(at + 1) === "to";
  const lead = isUpTo ? "until" : low(at);
  const led = BEFORE_A_TIME.has(lead) && lead !== "this" && lead !== "last";
  const start = at + (isUpTo ? 2 : led ? 1 : 0);
  const one = namedAt(words, start, today);
  if (one === null) return null;
  const { from, to, next } = one;
  const open = endsNow(words, next, lead);
  switch (lead) {
    case "since":
      return { days: { documentDateFrom: from }, at, next: open };
    case "after":
      return { days: { documentDateFrom: plusDays(to, 1) }, at, next };
    case "before": {
      const end = plusDays(nearest(one, today).from, -1);
      return { days: { documentDateTo: end }, at, next };
    }
    case "until":
    case "till":
    case "to":
    case "by": {
      const end = nearest(one, today).to;
      return { days: { documentDateTo: end }, at, next };
    }
  }
  return open > next
    ? { days: { documentDateFrom: from }, at, next: open }
    : { days: { documentDateFrom: from, documentDateTo: to }, at, next };
}

const SAYS_A_TIME =
  /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)?days?|weeks?|weekends?|months?|quarters?|years?|q[1-4]|recently|lately|ago|spring|summer|autumn|winter|christmas|today|yesterday|tomorrow|tonight|morning|afternoon|evening|night)$/;
const AROUND_A_TIME = setOf(
  "the a an this that last next past previous coming first early late mid end start beginning middle of couple few one two three four five six seven eight nine ten",
);
/** "32/12" after "dated" is meant for a day, though no calendar has it. */
const LIKE_A_DATE = /^\d{1,4}\/\d{1,4}$|^\d{1,4}([/.-])\d{1,2}\1\d{1,4}$/;
const BEFORE_A_DATE = setOf("dated of from on since until till before after");

const speaksOfTime = ({ low }: Word): boolean =>
  SAYS_A_TIME.test(low) || (monthOf(low) !== null && !ALSO_A_VERB.has(low));

/** A time that is spoken of and cannot be placed, from the word that leads to it on: "in the last quarter", "three days ago". */
function spokenAt(words: readonly Word[], at: number): TimeAt | null {
  const low = (place: number) => lowAt({ words }, place);
  const led = BEFORE_A_TIME.has(low(at)) && !AROUND_A_TIME.has(low(at));
  let place = led ? at + 1 : at;
  if (BEFORE_A_DATE.has(low(at)) && LIKE_A_DATE.test(low(at + 1))) {
    return { days: null, at, next: at + 2 };
  }
  while (AROUND_A_TIME.has(low(place)) || /^\d{1,3}$/.test(low(place))) {
    place += 1;
  }
  const isTime = (one: number): boolean => {
    const word = words[one];
    return word !== undefined && speaksOfTime(word);
  };
  if (!isTime(place)) return null;
  while (!words[place]?.ends && isTime(place + 1)) place += 1;
  return { days: null, at, next: place + 1 };
}

/** Every time that a sentence names, in its order. `today` is null when nobody said which day it is. */
export function timesIn(
  words: readonly Word[],
  today: string | null,
): readonly TimeAt[] {
  const placedAt = (at: number): TimeAt | null =>
    today === null
      ? null
      : (rangeAt(words, at, today) ?? spanAt(words, at, today));
  const times: TimeAt[] = [];
  let at = 0;
  while (at < words.length) {
    const spoken = spokenAt(words, at);
    // "One of this week's POs": the time that can be placed begins later.
    const placed = placedAt(at);
    const later = words
      .slice(at + 1, spoken?.next)
      .some((_, index) => spoken !== null && placedAt(at + 1 + index) !== null);
    const found = placed ?? (later ? null : spoken);
    if (found !== null) times.push(found);
    at = found?.next ?? at + 1;
  }
  return times;
}
