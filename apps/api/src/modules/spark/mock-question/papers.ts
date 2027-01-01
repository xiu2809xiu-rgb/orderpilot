import type { DocumentSearch } from "@orderpilot/shared";
import { asksForThem, isInTrouble } from "./asking.js";
import { leftOverIn } from "./left-over.js";
import {
  ALONE,
  areAskedFor,
  areVague,
  meaningOf,
  type Meaning,
} from "./meaning.js";
import { whoBegins } from "./names.js";
import type { OrderNamed } from "./numbers.js";
import { wishOf } from "./reading.js";
import type { TimeAsked } from "./times.js";
import { orderOf, wishesIn, type Wish } from "./wishes.js";
import { leaveOut, sentencesOf, wordsOf } from "./words.js";

// Which of the person's uploads a question asks for, as the offline mock reads
// it (ADR 0133): the kind of paper that it names, and what narrows it. What it
// says of them that no search can follow is named in the answer. Anything that
// names no paper, or that these rules do not understand, is left to the other
// rules and to the help guide: a wrong list is worse than a page of the guide.

/** One search, and what becomes of what it finds. */
export interface PapersAsked {
  readonly filters: DocumentSearch;
  /**
   * The app lists what is found, unless the newest of it is meant, or what
   * stands on it is asked and there is only one.
   */
  readonly then: "list" | "read-newest" | "offer-newest" | "read-only-one";
  /** The page to read, when one was named. */
  readonly page?: number | undefined;
  /** The order they are said to belong to. Its own papers stand on its page. */
  readonly order?: OrderNamed;
  /** It is asked how that order stands, which no paper tells. */
  readonly orderFirst?: true;
  /** What is searched by was only taken for a company: a word in small letters, or a country. */
  readonly guessed?: true;
}

/** All that a question asks of the uploads. */
export interface PapersWanted {
  /** One for each thing that is asked for. */
  readonly searches: readonly PapersAsked[];
  /** Something was said of time that a search cannot follow. */
  readonly time: TimeAsked["time"];
  /** What else no search can follow, as it was typed. */
  readonly leftOut: readonly string[];
}

/** An answer with more lists than this is no answer. */
const SEARCHES_MAX = 3;
/** The most that the search takes, and no question names a paper with more. */
const SEARCH_MAX = 100;

const textOfWish = ({ numbers, name }: Wish): string =>
  [...numbers, ...(name === undefined ? [] : [name])]
    .map(({ text }) => text)
    .join(" ")
    .slice(0, SEARCH_MAX)
    .trim();

/** What becomes of what is found. */
function thenOf({
  isNewest,
  opens,
  reads,
  stands,
}: Meaning): PapersAsked["then"] {
  if (isNewest) return opens ? "offer-newest" : "read-newest";
  return reads || stands ? "read-only-one" : "list";
}

/** The searches for what is wished for, each once. What is more than an answer can hold is left over. */
function searchesFor(
  meant: Meaning,
  wishes: readonly Wish[],
): readonly PapersAsked[] {
  const { sentence, page, orderFirst } = meant;
  const then = thenOf(meant);
  const searches = new Map<string, PapersAsked>();
  const each = wishes.flatMap((wish) =>
    (wish.states.length > 0 ? wish.states : [undefined]).map((one) => ({
      wish,
      state: one?.state,
    })),
  );
  for (const { wish, state } of each) {
    const search = textOfWish(wish);
    const filters = {
      ...(search === "" ? {} : { search }),
      ...(wish.type === null ? {} : { type: wish.type }),
      ...(state === undefined ? {} : { state }),
      ...wish.days,
    };
    const key = JSON.stringify(filters);
    if (searches.has(key)) continue;
    if (searches.size === SEARCHES_MAX) {
      leaveOut(sentence, [...wish.numbers, ...(wish.name ? [wish.name] : [])]);
      continue;
    }
    const order = orderOf(wish.numbers);
    searches.set(key, {
      filters,
      then,
      ...(page === undefined ? {} : { page }),
      ...(order === undefined ? {} : { order }),
      ...(orderFirst && order?.by === "po" ? { orderFirst } : {}),
      ...(wish.guessed ? { guessed: true } : {}),
    });
  }
  return [...searches.values()];
}

/** What one sentence asks for, or null when it is none of these rules' business. */
function papersIn(
  text: string,
  today: string | null,
  before = ALONE,
): PapersWanted | null {
  const read = wishOf(text, today);
  const { sentence, numbers, kinds } = read;
  if (kinds.length + numbers.length === 0) return null;
  const meant = meaningOf(read, today, before);
  if (meant === null || !areAskedFor(meant)) return null;
  const { names, time, reads, ofOne } = meant;
  const wishes = wishesIn(sentence, {
    ...meant,
    kinds: read.only?.kinds ?? kinds,
  }).map((wish) => ({
    ...wish,
    type: wish.type ?? read.only?.kinds[0]?.type ?? null,
  }));
  // The search takes no single letter, and to leave it out would answer something else.
  if (wishes.some((wish) => textOfWish(wish).length === 1)) return null;
  const searches = searchesFor(meant, wishes);
  const named = [...kinds, ...numbers, ...names].map(({ at }) => at);
  const leftOut = leftOverIn(sentence, reads || ofOne ? named : null);
  // "Anything overdue from Quillon" may be orders.
  const isVague = kinds.length > 0 && areVague(kinds);
  return leftOut === null || (isVague && leftOut.length > 0)
    ? null
    : { searches, time, leftOut };
}

/** How much of what was said a search follows: two things in "the invoices from Quillon". */
const countOf = (wanted: PapersWanted | null): number =>
  (wanted?.searches ?? []).reduce(
    (sum, { filters }) => sum + Object.keys(filters).length,
    0,
  );
const filtersOf = (wanted: PapersWanted | null): string =>
  JSON.stringify(wanted?.searches.map(({ filters }) => filters));
const areTheSame = (
  one: PapersWanted | null,
  two: PapersWanted | null,
): boolean => one !== null && filtersOf(one) === filtersOf(two);

/** Whether a sentence asks for papers, whichever they are: "Can you find their invoice?" */
function isRequestIn(text: string, today: string | null): boolean {
  const { sentence, kinds } = wishOf(text, today);
  return asksForThem(sentence, kinds);
}

/** "It is for PO 4500123." and "I need their invoice." go on with what was named, and "PO 4500123?" asks for another thing. */
const SAYS_MORE =
  /^(?:(?:and )?(?:for|from|of|dated)|it(?:['\u2019]?s)?|the (?:\w+ )?number is)\b|\b(?:their|its|from (?:them|him|her))\b/i;
/** "What is the total?" and "Is it paid?" ask something of the papers before them, and "It is urgent." does not. */
const ASKS_OF_THEM =
  /^(?:what|who|when|which|how|is|are|was|were|has|have|had|do|does|did)\b/i;

/** "Do we have the packing list?" names no more than a kind, and is asked of what was named before. "My packing lists" are all of them. */
const isOnlyAKind = (wanted: PapersWanted | null, text: string): boolean =>
  wanted !== null &&
  wanted.searches.every(
    ({ filters, then }) =>
      then === "list" && Object.keys(filters).join() === "type",
  ) &&
  !/\b(?:my|our|all|any)\b/i.test(text);

/** A sentence, or several that were read together, and what it asks for. */
interface Said {
  readonly text: string;
  readonly wanted: PapersWanted | null;
}

/** What a sentence says together with the one before it, or null when no closer search comes of it. */
function saidTogether(
  last: Said,
  sentence: string,
  today: string | null,
): Said | null {
  const text = `${last.text}, ${sentence}`;
  const hadAsked = isRequestIn(last.text, today);
  const asks = isRequestIn(sentence, today);
  const isStory = asks && !hadAsked && last.wanted === null;
  const begins = wordsOf(last.text).length;
  const wanted = papersIn(text, today, {
    isAsked: hadAsked || asks,
    story: isStory ? begins : 0,
    begins,
  });
  const isAsked = last.wanted !== null && ASKS_OF_THEM.test(sentence);
  // A wish that was clear by itself is only made closer by words that were all understood.
  const isTalk =
    last.wanted !== null &&
    (wanted?.leftOut.length ?? 0) > last.wanted.leftOut.length;
  const isCloser = countOf(wanted) > countOf(last.wanted) && !isTalk;
  return isCloser || (isAsked && areTheSame(wanted, last.wanted))
    ? { text, wanted }
    : null;
}

/**
 * "Do we have the invoice? Quillon is asking for it.": that may be whose it is,
 * or a colleague, so it is named and not searched for.
 */
function withWhoAsks(last: Said, sentence: string, today: string | null): Said {
  const { wanted } = last;
  const who = whoBegins(wishOf(sentence, today).sentence);
  const isOpen = wanted?.searches.every(
    ({ filters }) => filters.search === undefined,
  );
  return wanted === null || who === null || isOpen !== true
    ? last
    : { ...last, wanted: { ...wanted, leftOut: [...wanted.leftOut, who] } };
}

/**
 * What the sentences of a question ask for, each by itself. One that asks for
 * nothing may say more of the papers before it: "Looking for a packing list. It
 * should be from Quillon."
 */
function wantedIn(
  question: string,
  today: string | null,
): readonly PapersWanted[] {
  const all: Said[] = [];
  for (const text of sentencesOf(question)) {
    const wanted = papersIn(text, today);
    const last = all.at(-1);
    const goesOn =
      last !== undefined &&
      (wanted === null || SAYS_MORE.test(text) || isOnlyAKind(wanted, text));
    const both = goesOn ? saidTogether(last, text, today) : null;
    if (both !== null) all.splice(-1, 1, both);
    else if (wanted !== null || !last?.wanted) all.push({ text, wanted });
    else all.splice(-1, 1, withWhoAsks(last, text, today));
  }
  return all.flatMap(({ wanted }) => wanted ?? []);
}

/** What a question asks of the person's uploads, or null when it asks for none of them. */
export function papersAskedOf(
  question: string,
  today: string | null,
): PapersWanted | null {
  if (isInTrouble(sentencesOf(question).join(" "))) return null;
  const wanted = wantedIn(question, today);
  const all = new Map(
    wanted
      .flatMap(({ searches }) => searches)
      .map((asked) => [JSON.stringify(asked.filters), asked]),
  );
  if (all.size === 0) return null;
  const searches = [...all.values()].slice(0, SEARCHES_MAX);
  return {
    // Several lists are the answer, and no one paper of them is read.
    searches:
      searches.length === 1
        ? searches
        : searches.map((asked) => ({
            ...asked,
            then: "list",
            page: undefined,
          })),
    time: wanted.find(({ time }) => time !== "none")?.time ?? "none",
    leftOut: [...new Set(wanted.flatMap(({ leftOut }) => leftOut))],
  };
}
