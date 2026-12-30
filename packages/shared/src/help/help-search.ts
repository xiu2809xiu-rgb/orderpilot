import { isOneSlipApart } from "../close-names.js";
import type { HelpTopicText } from "./help-topic.js";
import { helpWords } from "./help-words.js";

/**
 * From this score on, a page answers the question. Below it Spark says that the
 * guide does not cover it: no answer is better than the wrong page.
 */
export const HELP_ANSWERS = 0.45;
/** From this score on, a page is worth naming to a person who may pick another one. */
export const HELP_IS_CLOSE = 0.25;

/** A word that is one slip away counts, but less than the word itself. */
const NEAR_COUNTS = 0.8;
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

export interface HelpMatch<Topic extends HelpTopicText> {
  readonly topic: Topic;
  /** From 0 to 1: how much of what was asked is what the page is asked for. */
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
  if (!isOneSlipApart(asked, known)) return false;
  return (
    asked.length !== known.length ||
    longest >= OTHER_LETTER_FROM ||
    inOrder(asked) === inOrder(known)
  );
}

const isOnItsWayTo = (asked: string, known: string): boolean =>
  asked.length > 1 && known.startsWith(asked);

/** A word of a question, and the words of the guide that it stands for. */
interface Asked {
  readonly weight: number;
  /** One word when the guide has it, else every word that it may have been meant for. */
  readonly near: ReadonlyMap<string, number>;
}

interface PreparedPage<Topic> {
  readonly topic: Topic;
  /** The title and every other wording, each as its words. */
  readonly wordings: readonly (readonly string[])[];
  /** In how many of those each word stands. */
  readonly often: ReadonlyMap<string, number>;
}

/**
 * The search over the guide, prepared once. A page is known by its title, its
 * other wordings and the questions that people asked for it, and a question is
 * held against those in two ways: against the one that comes nearest, and
 * against all of them together. A word weighs more the fewer pages it is used
 * for, and a word that no page is asked with weighs most: "delete a flight" is
 * not "delete an upload".
 */
export function helpSearch<Topic extends HelpTopicText>(
  topics: readonly Topic[],
  questions: Readonly<Record<string, readonly string[]>> = {},
): HelpSearch<Topic> {
  const pages: readonly PreparedPage<Topic>[] = topics.map((topic) => {
    const wordings = [
      topic.title,
      ...topic.asks,
      ...(questions[topic.id] ?? []),
    ].map(helpWords);
    return { topic, wordings, often: countOf(wordings.flat()) };
  });
  const pagesWith = countOf(pages.flatMap(({ often }) => [...often.keys()]));
  const weight = (word: string): number =>
    Math.log(1 + topics.length / (pagesWith.get(word) ?? 1));

  const nearTo = (
    word: string,
    unfinished: boolean,
  ): ReadonlyMap<string, number> => {
    // A word that the guide has is meant as it stands: "PI" is not on its way to "picture".
    if (pagesWith.has(word)) return new Map([[word, 1]]);
    const near = [...pagesWith.keys()].filter(
      (known) =>
        isOneSlipAway(word, known) || (unfinished && isOnItsWayTo(word, known)),
    );
    return new Map(near.map((known) => [known, NEAR_COUNTS]));
  };

  /** How much a question and one wording say the same: what only one of them has speaks against it. */
  const likeOne = (
    asked: readonly Asked[],
    wording: readonly string[],
  ): number => {
    let shared = 0;
    let missing = 0;
    const used = new Set<Asked>();
    for (const word of wording) {
      const by = asked.find(({ near }) => near.has(word));
      const same = by?.near.get(word) ?? 0;
      if (by !== undefined) used.add(by);
      shared += same * weight(word);
      missing += (1 - same) * weight(word);
    }
    if (shared === 0) return 0;
    const extra = sumOf(asked.filter((one) => !used.has(one)));
    const share = Math.min(1, EXTRA_WORDS_COUNT / asked.length);
    return shared / (shared + missing + share * extra);
  };

  /**
   * How usual the words of a question are for a page. Once is a half and three
   * times three quarters, so a page that is often asked with a word comes before
   * one that has it by chance.
   */
  const likeAll = (
    asked: readonly Asked[],
    often: ReadonlyMap<string, number>,
  ): number => {
    const usual = asked.map(({ weight: weighs, near }) => {
      const each = Array.from(near, ([word, counts]) => {
        const times = often.get(word) ?? 0;
        return counts * (times / (times + 1));
      });
      return weighs * Math.max(0, ...each);
    });
    return usual.reduce((sum, one) => sum + one, 0) / sumOf(asked);
  };

  return (question, typing = false) => {
    const words = helpWords(question);
    if (words.length === 0) return [];
    const ends = typing && /[\p{L}\p{N}]$/u.test(question);
    const asked = words.map((word, index) => ({
      weight: weight(word),
      near: nearTo(word, ends && index === words.length - 1),
    }));
    return pages
      .map(({ topic, wordings, often }) => {
        const one = Math.max(...wordings.map((each) => likeOne(asked, each)));
        return { topic, score: (one + likeAll(asked, often)) / 2 };
      })
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score);
  };
}

const sumOf = (asked: readonly Asked[]): number =>
  asked.reduce((sum, { weight }) => sum + weight, 0);

function countOf(words: readonly string[]): ReadonlyMap<string, number> {
  const count = new Map<string, number>();
  for (const word of words) count.set(word, (count.get(word) ?? 0) + 1);
  return count;
}
