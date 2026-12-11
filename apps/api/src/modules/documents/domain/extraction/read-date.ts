import { spacedText } from "./prompt-text.js";
import { readOk, readProblem, type Reading } from "./reading.js";

// English month names only in v1. Every pattern is a literal: the repository's
// Semgrep rules refuse a pattern built from a string.

const NAMED_DAY_FIRST =
  /^(?:(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tues|tue|wed|thurs|thur|thu|mon|fri|sat|sun)\.?,?\p{White_Space}+)?(\d{1,2})(?:st|nd|rd|th)?[\p{White_Space}/.-]+(january|february|march|april|may|june|july|august|september|october|november|december|sept|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\.?[\p{White_Space}/.,-]+(\d{4}|\d{2})$/iu;

const NAMED_MONTH_FIRST =
  /^(?:(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tues|tue|wed|thurs|thur|thu|mon|fri|sat|sun)\.?,?\p{White_Space}+)?(january|february|march|april|may|june|july|august|september|october|november|december|sept|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\.?\p{White_Space}+(\d{1,2})(?:st|nd|rd|th)?,?\p{White_Space}+(\d{4}|\d{2})$/iu;

const YEAR_FIRST = /^(\d{4})([/.-])(\d{1,2})\2(\d{1,2})$/;
const NUMERIC = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})$/;

const MONTHS: readonly string[] = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];

/** Orders are placed in these years: a date outside is a misreading, not a date. */
const FIRST_YEAR = 2000;
const LAST_YEAR = 2099;

const isLeap = (year: number): boolean =>
  year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

function daysIn(month: number, year: number): number {
  if (month === 2) return isLeap(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

const pad = (n: number, width: number): string =>
  String(n).padStart(width, "0");

/** A date by its parts, or a problem when it is not one that exists. */
function built(year: number, month: number, day: number): Reading {
  const real =
    year >= FIRST_YEAR &&
    year <= LAST_YEAR &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysIn(month, year);
  return real
    ? readOk(`${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`)
    : readProblem("bad_format");
}

const yearOf = (text: string): number =>
  text.length === 2 ? FIRST_YEAR + Number(text) : Number(text);

const monthOf = (name: string): number =>
  MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/**
 * A printed date as YYYY-MM-DD. It never guesses: when day and month can be
 * read either way (03/04/2026) it says so and gives no date, because a wrong
 * date that looks right is worse than an empty one. No `Date` object is used:
 * the days of each month are computed by rule.
 */
export function readDate(printed: string): Reading {
  const text = spacedText(printed.normalize("NFKC")).replace(/ +/g, " ");

  const dayFirst = NAMED_DAY_FIRST.exec(text);
  if (dayFirst?.[1] !== undefined) {
    return built(
      yearOf(dayFirst[3] ?? ""),
      monthOf(dayFirst[2] ?? ""),
      Number(dayFirst[1]),
    );
  }
  const monthFirst = NAMED_MONTH_FIRST.exec(text);
  if (monthFirst?.[1] !== undefined) {
    return built(
      yearOf(monthFirst[3] ?? ""),
      monthOf(monthFirst[1]),
      Number(monthFirst[2]),
    );
  }
  const yearFirst = YEAR_FIRST.exec(text);
  if (yearFirst?.[1] !== undefined) {
    return built(
      Number(yearFirst[1]),
      Number(yearFirst[3]),
      Number(yearFirst[4]),
    );
  }
  const numeric = NUMERIC.exec(text);
  if (numeric?.[1] !== undefined) {
    const first = Number(numeric[1]);
    const second = Number(numeric[3]);
    const year = yearOf(numeric[4] ?? "");
    if (first === second) return built(year, second, first);
    if (first > 12) return built(year, second, first);
    if (second > 12) return built(year, first, second);
    return readProblem("date_ambiguous");
  }
  return readProblem("bad_format");
}
