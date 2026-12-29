import { editDistance } from "../close-names.js";
import type { HelpTopicText } from "./help-topic.js";
import { helpWords } from "./help-words.js";

/**
 * From this score on, a page answers the question. Below it Spark says that the
 * guide does not cover it: no answer is better than the wrong page.
 */
export const HELP_ANSWERS = 0.5;
/** From this score on, a page is worth naming to a person who may pick another one. */
export const HELP_IS_CLOSE = 0.3;

/** A word that is one slip away counts, but less than the word itself. */
const SLIP_COUNTS = 0.8;
/** Shorter words must match: "form" and "from" are one slip apart. */
const SLIP_FROM_LETTERS = 5;
/** Below this length a changed letter makes another word: "stock" and "stuck". */
const OTHER_LETTER_FROM = 6;

/**
 * Of the words that a question has and a wording has not, so many count in
 * full. The longer the question, the less each of them says: a person who tells
 * a whole story uses many words that are not the point.
 */
const EXTRA_WORDS_COUNT = 2.5;
/** An extra word that the page uses elsewhere speaks less against it. */
const KNOWN_ELSEWHERE = 0.6;

export interface HelpMatch<Topic extends HelpTopicText> {
  readonly topic: Topic;
  /** From 0 to 1: how much of what was asked and of the wording is the same. */
  readonly score: number;
}

export type HelpSearch<Topic extends HelpTopicText> = (
  question: string,
  /** The last word may still be on its way, as in a search field: "uplo". */
  typing?: boolean,
) => readonly HelpMatch<Topic>[];

const inOrder = (word: string): string => Array.from(word).sort().join("");

/** Two letters swapped, one left out, one too many, or one changed in a longer word. */
function isOneSlipAway(asked: string, known: string): boolean {
  const longest = Math.max(asked.length, known.length);
  // People slip inside a word and hardly ever at its first letter.
  if (longest < SLIP_FROM_LETTERS || !known.startsWith(asked.charAt(0))) {
    return false;
  }
  if (Math.abs(asked.length - known.length) > 1) return false;
  if (editDistance(asked, known) !== 1) return false;
  return (
    asked.length !== known.length ||
    longest >= OTHER_LETTER_FROM ||
    inOrder(asked) === inOrder(known)
  );
}

/** How far two words are the same: 1, less for a slip or a word still being typed, or 0. */
function sameness(asked: string, known: string, unfinished: boolean): number {
  if (asked === known) return 1;
  if (unfinished && asked.length > 1 && known.startsWith(asked)) {
    return SLIP_COUNTS;
  }
  return isOneSlipAway(asked, known) ? SLIP_COUNTS : 0;
}

/** The word of a question that comes nearest to a word of the guide, and how near. */
interface Nearest {
  readonly same: number;
  readonly by: string;
}

interface PreparedPage<Topic> {
  readonly topic: Topic;
  /** The title and each of the other wordings, as words. */
  readonly wordings: readonly (readonly string[])[];
  /** Every word of those, and of the text of the page. */
  readonly known: ReadonlySet<string>;
}

/**
 * The search over the guide, prepared once. A question is held against each
 * wording of each page: what both have speaks for the page, what only one has
 * speaks against it. A word weighs more the fewer pages use it, and a word that
 * no page uses weighs most: "delete a flight" is not "delete an upload".
 */
export function helpSearch<Topic extends HelpTopicText>(
  topics: readonly Topic[],
): HelpSearch<Topic> {
  const pages: readonly PreparedPage<Topic>[] = topics.map((topic) => {
    const wordings = [topic.title, ...topic.asks].map(helpWords);
    const text = [topic.intro ?? "", ...topic.steps, topic.note ?? ""];
    return {
      topic,
      wordings,
      known: new Set([...wordings.flat(), ...helpWords(text.join(" "))]),
    };
  });
  const pagesWith = new Map<string, number>();
  for (const { wordings } of pages) {
    for (const word of new Set(wordings.flat())) {
      pagesWith.set(word, (pagesWith.get(word) ?? 0) + 1);
    }
  }
  const weight = (word: string): number =>
    Math.log(1 + topics.length / (pagesWith.get(word) ?? 1));

  /**
   * For each word of the guide, the word of the question that comes nearest to
   * it. A word that the guide has is meant as it stands: "PI" is not on its way
   * to "picture".
   */
  const nearestOf = (
    asked: readonly string[],
    unfinished: string | undefined,
  ): ReadonlyMap<string, Nearest> => {
    const nearest = new Map<string, Nearest>();
    for (const word of pagesWith.keys()) {
      for (const one of asked) {
        if (one !== word && pagesWith.has(one)) continue;
        const same = sameness(one, word, one === unfinished);
        if (same > (nearest.get(word)?.same ?? 0)) {
          nearest.set(word, { same, by: one });
        }
      }
    }
    return nearest;
  };

  const scoreOf = (
    asked: readonly string[],
    wording: readonly string[],
    known: ReadonlySet<string>,
    nearest: ReadonlyMap<string, Nearest>,
  ): number => {
    let shared = 0;
    let missing = 0;
    const used = new Set<string>();
    for (const word of wording) {
      const near = nearest.get(word);
      if (near !== undefined) used.add(near.by);
      shared += (near?.same ?? 0) * weight(word);
      missing += (1 - (near?.same ?? 0)) * weight(word);
    }
    if (shared === 0) return 0;
    const extra = asked
      .filter((word) => !used.has(word))
      .reduce(
        (sum, word) =>
          sum + weight(word) * (known.has(word) ? KNOWN_ELSEWHERE : 1),
        0,
      );
    const share = Math.min(1, EXTRA_WORDS_COUNT / asked.length);
    return shared / (shared + missing + share * extra);
  };

  return (question, typing = false) => {
    const asked = helpWords(question);
    const last = /[\p{L}\p{N}]$/u.test(question) ? asked.at(-1) : undefined;
    const nearest = nearestOf(asked, typing ? last : undefined);
    return pages
      .map(({ topic, wordings, known }) => ({
        topic,
        score: Math.max(
          ...wordings.map((wording) => scoreOf(asked, wording, known, nearest)),
        ),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score);
  };
}
