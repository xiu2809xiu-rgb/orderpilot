import type { DocumentSearch, DocumentState } from "@orderpilot/shared";
import { asidesIn, endOfWish } from "./asides.js";
import {
  asksAbout,
  asksByNumber,
  asksForAField,
  asksForPapers,
  asksForThem,
  asksOfOne,
  asksOfTheOrder,
  asksToOpen,
  asksWhatItSays,
  isAboutTheApp,
  isAboutTheWork,
  isInTrouble,
  meansTheNewest,
  saysJustUploaded,
  startsUnknown,
  withoutWhose,
} from "./asking.js";
import { timesIn, type PrintedDays, type TimeAt } from "./dates.js";
import { kindsIn, type KindAt } from "./kinds.js";
import { leftOverIn, passRelations, passWhatLeads } from "./left-over.js";
import { guessedIn, LEAST_SURE, namesIn, type NameAt } from "./names.js";
import { numbersIn, type NumberAt, type OrderNamed } from "./numbers.js";
import { isTurnedRound, stateIn } from "./states.js";
import { timeIn, type TimeAsked } from "./times.js";
import { orderOf, wishesIn, type Wish } from "./wishes.js";
import {
  isOpenAt,
  leaveOut,
  lowAt,
  pass,
  sentenceOf,
  sentencesOf,
  use,
  wordsOf,
  type Sentence,
  type Word,
} from "./words.js";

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
  readonly page?: number;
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

/** What a sentence names, read before anything is made of it. */
interface Read {
  readonly sentence: Sentence;
  readonly times: readonly TimeAt[];
  readonly page: number | undefined;
  readonly numbers: readonly NumberAt[];
  readonly kinds: readonly KindAt[];
}

/** "page 2", when the page of a paper is asked for. */
function pageIn(sentence: Sentence): number | undefined {
  const at = sentence.words.findIndex(
    ({ low }, place) =>
      low === "page" && /^[1-9]\d{0,3}$/.test(lowAt(sentence, place + 1)),
  );
  if (at === -1) return undefined;
  use(sentence, at, at + 2);
  return Number(lowAt(sentence, at + 1));
}

function readOf(words: readonly Word[], today: string | null): Read {
  const sentence = sentenceOf(words);
  const times = timesIn(words, today);
  for (const { at, next } of times) use(sentence, at, next);
  const page = pageIn(sentence);
  const numbers = numbersIn(sentence);
  return { sentence, times, page, numbers, kinds: kindsIn(sentence) };
}

/**
 * The part of a sentence that says what is wanted. It ends where somebody goes on
 * to say why: "the PO from Quillon, because the customer called". And "my
 * documents, but only the invoices" begins with the invoices.
 */
function wishOf(text: string, today: string | null): Read {
  const whole = readOf(wordsOf(text), today);
  const { sentence, numbers, kinds } = whole;
  const { words } = sentence;
  const but = words.findIndex(
    ({ low }, at) => low === "but" && lowAt(sentence, at + 1) === "only",
  );
  const isOnly = but !== -1 && kinds.some(({ at }) => at > but);
  const first = Math.min(...[...numbers, ...kinds].map(({ at }) => at));
  const end = endOfWish(sentence, kinds, first);
  return isOnly || end < words.length
    ? readOf(words.slice(isOnly ? but + 2 : 0, end), today)
    : whole;
}

/** What a sentence says of the papers that it names. */
interface Meaning extends Read {
  /** As it was typed, without the reason behind it. */
  readonly said: string;
  readonly names: readonly NameAt[];
  readonly days: PrintedDays | null;
  readonly time: TimeAsked["time"];
  readonly states: readonly DocumentState[];
  /** By a state or a date: "the confirmed PO" is one, and "the PO is confirmed" is none. */
  readonly isChosen: boolean;
  /** It is asked how the order of a PO stands, and no paper tells that. */
  readonly orderFirst: boolean;
  readonly isRequest: boolean;
  /** Something is asked of one paper of their own, whichever it is: "the total on my last invoice". */
  readonly ofOne: boolean;
  readonly isNewest: boolean;
  /** What stands on a paper is asked. */
  readonly reads: boolean;
  /** It is asked how it stands with one: "Has PO 4500123 been confirmed?" */
  readonly stands: boolean;
  readonly opens: boolean;
  /** It is said what they are for: "for the meeting". */
  readonly hasPurpose: boolean;
  /** A word is left that no rule knows. */
  readonly isUnknown: boolean;
}

/** "Anything from Quillon" is papers, and "anything" is not. */
const areVague = (kinds: readonly KindAt[]): boolean =>
  kinds.every(({ vague }) => vague === true);

/**
 * What is meant, or null when it is not for these rules: a question about the
 * app or an order, one that says "not", and a verb that none of them knows. Each
 * step marks the words that it understood, and the next one reads the rest.
 */
function meaningOf(read: Read, today: string | null): Meaning | null {
  const { sentence, times, page, numbers, kinds } = read;
  const { words } = sentence;
  const said = words.map(({ typed }) => typed).join(" ");
  if (isAboutTheApp(said, sentence)) return null;
  const asked = withoutWhose(sentence, kinds);
  const order = orderOf(numbers);
  const orderFirst =
    order !== undefined && asksOfTheOrder(said, sentence, kinds);
  // What an order's own tool tells is asked of the order: "the total on the invoice of SO-0051".
  const isOfTheOrder =
    order?.by === "order" &&
    (areVague(kinds) || orderFirst || asksForAField(asked));
  if (isOfTheOrder) return null;

  const when = new Set(
    times.flatMap(({ at, next }) => [...words.keys()].slice(at, next)),
  );
  const asides = asidesIn(sentence, when);
  const { days, time } = timeIn(sentence, times, kinds, asides, today);
  const written = namesIn(sentence, kinds, numbers);
  const starts = [...kinds, ...numbers, ...written].map(({ at }) => at);
  const standing = stateIn(sentence, starts, !kinds.some(({ many }) => many));
  const isDenied = isTurnedRound(sentence) || lowAt(sentence, 0) === "why";
  if (isDenied && !orderFirst) return null;

  passRelations(sentence, { kinds, numbers, names: written, times: when });
  // As a word of a paper "open" says how it stands: "my open POs".
  const opens = asksToOpen(said);
  if (opens) {
    pass(
      sentence,
      words.findIndex(({ low }) => /^(?:open|go|take)$/.test(low)),
    );
  }
  const names =
    written.length + numbers.length === 0
      ? guessedIn(sentence, kinds)
      : written;
  if (startsUnknown(sentence)) return null;
  const isUnknown = [...words.keys()].some(
    (at) => isOpenAt(sentence, at) && !sentence.left.has(at),
  );
  const isRequest =
    asksForThem(sentence, kinds) || (names.length > 0 && asksAbout(sentence));
  passWhatLeads(sentence, Math.min(...starts));

  const ofOne = asksOfOne(sentence, kinds, {
    text: asked,
    isRequest,
    isDated: days !== null,
  });
  // "What needs checking on my last upload?" does not choose the paper by it.
  const isOfIt =
    ofOne && standing.states.includes("needs_review") && !standing.chooses;
  const states = isOfIt ? [] : standing.states;
  const isAnyOne =
    names.length + numbers.length + states.length === 0 && days === null;
  const isNewest =
    meansTheNewest(sentence, kinds) ||
    (saysJustUploaded(said) && isAnyOne && kinds.some(({ many }) => !many));
  return {
    ...read,
    said,
    names,
    days,
    time,
    states,
    isChosen: standing.chooses || days !== null,
    orderFirst,
    isRequest,
    ofOne,
    isNewest,
    reads: isNewest || page !== undefined || asksWhatItSays(asked),
    stands: standing.stands,
    opens,
    hasPurpose: asides.size > 0,
    isUnknown,
  };
}

/** Whether the papers are asked for, and not only spoken of. */
function areAskedFor(meant: Meaning): boolean {
  const { sentence, said, numbers, kinds, names, days, states } = meant;
  const isNamed = names.length > 0;
  // "Do we need an invoice for India?" names no paper, and "do I need to check the PO from Quillon?" does.
  const isOneMeant =
    meant.ofOne ||
    meant.isNewest ||
    saysJustUploaded(said) ||
    numbers.length > 0 ||
    names.some(({ rank }) => rank < LEAST_SURE);
  if (isAboutTheWork(sentence, said, isOneMeant)) return false;
  if (numbers.length > 0) {
    return kinds.length > 0 || asksByNumber(sentence, numbers, meant.isUnknown);
  }
  if (areVague(kinds) && !isNamed && states.length === 0) return false;
  const isNarrowed = states.length > 0 || days !== null;
  // With nothing that tells which papers are meant, every word has to be known.
  const isClear = isNamed || isNarrowed || !meant.isUnknown;
  return (
    meant.ofOne ||
    (isClear &&
      asksForPapers(sentence, kinds, {
        isRequest: meant.isRequest,
        isNamed,
        isNarrowed,
        isChosen: meant.isChosen,
        hasTime: meant.time !== "none",
        hasPurpose: meant.hasPurpose,
        saysMore: meant.isUnknown,
      }))
  );
}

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
  const { sentence, days, states, page, orderFirst } = meant;
  const then = thenOf(meant);
  const searches = new Map<string, PapersAsked>();
  const each = wishes.flatMap((wish) =>
    (states.length > 0 ? states : [undefined]).map((state) => ({
      wish,
      state,
    })),
  );
  for (const { wish, state } of each) {
    const search = textOfWish(wish);
    const filters = {
      ...(search === "" ? {} : { search }),
      ...(wish.type === null ? {} : { type: wish.type }),
      ...(state === undefined ? {} : { state }),
      ...days,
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
      ...(wish.name?.guessed === true ? { guessed: true } : {}),
    });
  }
  return [...searches.values()];
}

/** What one sentence asks for, or null when it is none of these rules' business. */
function papersIn(text: string, today: string | null): PapersWanted | null {
  const read = wishOf(text, today);
  const { sentence, numbers, kinds } = read;
  if (kinds.length + numbers.length === 0) return null;
  const meant = meaningOf(read, today);
  if (meant === null || !areAskedFor(meant)) return null;
  const { names, time, reads } = meant;
  const wishes = wishesIn(sentence, { kinds, numbers, names });
  // The search takes no single letter, and to leave it out would answer something else.
  if (wishes.some((wish) => textOfWish(wish).length === 1)) return null;
  const searches = searchesFor(meant, wishes);
  leaveOut(
    sentence,
    wishes.flatMap(({ others }) => others),
  );
  const named = [...kinds, ...numbers, ...names].map(({ at }) => at);
  const leftOut = leftOverIn(sentence, reads ? named : null);
  // "Anything overdue from Quillon" may be orders.
  const isVague = kinds.length > 0 && areVague(kinds);
  return leftOut === null || (isVague && leftOut.length > 0)
    ? null
    : { searches, time, leftOut };
}

/** What a question asks of the person's uploads, or null when it asks for none of them. */
export function papersAskedOf(
  question: string,
  today: string | null,
): PapersWanted | null {
  if (isInTrouble(question)) return null;
  const wanted = sentencesOf(question).flatMap(
    (sentence) => papersIn(sentence, today) ?? [],
  );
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
        : searches.map((asked) => ({ ...asked, then: "list" })),
    time: wanted.find(({ time }) => time !== "none")?.time ?? "none",
    leftOut: [...new Set(wanted.flatMap(({ leftOut }) => leftOut))],
  };
}
