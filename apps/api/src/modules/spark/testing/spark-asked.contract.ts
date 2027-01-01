import type { DocumentSearch } from "@orderpilot/shared";
import { expect } from "vitest";
import {
  papersAskedOf,
  type PapersAsked,
  type PapersWanted,
} from "../mock-question/papers.js";

// What the offline mock reads in a question, for the tests of its readers.

/** A Friday, and the first day of a year. */
export const TODAY = "2027-01-01";

export const wantedIn = (
  question: string,
  today: string | null = TODAY,
): PapersWanted | null => papersAskedOf(question, today);

/** The one search that a question leads to, or null for none. Two of them fail the test. */
export function askedIn(question: string): PapersAsked | null {
  const searches = wantedIn(question)?.searches ?? [];
  expect(searches.length, question).toBeLessThan(2);
  return searches[0] ?? null;
}

/** Each question, and the filters of every search that it has to lead to. */
export function expectSearches(
  table: readonly (readonly [string, ...DocumentSearch[]])[],
  today: string | null = TODAY,
): void {
  for (const [question, ...searches] of table) {
    const wanted = wantedIn(question, today);
    expect(
      wanted?.searches.map(({ filters }) => filters),
      question,
    ).toEqual(searches);
  }
}

/** Questions that are left to the other rules and to the help guide. */
export function expectNone(questions: readonly string[]): void {
  for (const question of questions) {
    expect(wantedIn(question), question).toBeNull();
  }
}

/** Each question, and what an answer has to say that it left out. */
export function expectLeftOut(
  table: readonly (readonly [string, ...string[]])[],
): void {
  for (const [question, ...leftOut] of table) {
    expect(wantedIn(question)?.leftOut, question).toEqual(leftOut);
  }
}
