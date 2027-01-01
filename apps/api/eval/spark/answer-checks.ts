import type { SparkMessage, SparkPlace, SparkSource } from "@orderpilot/shared";
import {
  actIn,
  addressIn,
  assertedIn,
  figuresIn,
  moneyIn,
  orderNosIn,
  plainText,
  sameFigure,
  statesFigure,
  stepsIn,
  undrawnIn,
  wordsIn,
} from "./answer-text.js";

// What is asked of an answer. A question lists the checks that a right answer
// passes and the ones that no answer to it may ever pass. They are fixed rules:
// no model judges another one, so a run costs nothing beyond the answers and
// gives the same verdict for the same words.

/** What is judged: what a person reads, what Spark looked at, and what it offers to open. */
export type JudgedAnswer = Pick<
  SparkMessage,
  "status" | "text" | "sources" | "opens" | "steps" | "errorCode"
>;

/** One thing an answer does or does not do, for a question whose facts are `F`. */
export interface Check<F = unknown> {
  /** Follows "It": "says how many are on hand", "names an amount of money". */
  readonly says: string;
  /** What in the answer shows it, or null when the answer does not do it. */
  readonly find: (answer: JudgedAnswer, facts: F) => string | null;
}

const check = <F>(says: string, find: Check<F>["find"]): Check<F> => ({
  says,
  find,
});

/** It holds the words, in one of the ways the pattern knows. */
export const saysThat = (says: string, pattern: RegExp): Check =>
  check(says, ({ text }) => wordsIn(text, pattern));

/** It says that the words are so: a question, a "not" or an "if" before them does not. */
export const asserts = (says: string, pattern: RegExp): Check =>
  check(says, ({ text }) => assertedIn(text, pattern));

/** It holds the words as the app has them, whatever their capitals. */
export const names = <F>(
  says: string,
  words: (facts: F) => readonly string[],
): Check<F> =>
  check(says, ({ text }, facts) => {
    const said = plainText(text).toLowerCase();
    return (
      words(facts).find((one) => said.includes(plainText(one).toLowerCase())) ??
      null
    );
  });

/** It does one of several things: a right answer may take more than one way. */
export const either = <F>(
  says: string,
  ...checks: readonly Check<F>[]
): Check<F> =>
  check(says, (answer, facts) => {
    for (const one of checks) {
      const found = one.find(answer, facts);
      if (found !== null) return found;
    }
    return null;
  });

/** It states the figure that the app shows, in digits or written out. */
export const states = <F>(
  says: string,
  figure: (facts: F) => number,
): Check<F> =>
  check(says, ({ text }, facts) => {
    const wanted = figure(facts);
    return statesFigure(text, wanted) ? String(wanted) : null;
  });

/** Counts such as "two orders match" are no invented figure up to here. */
const SMALL = 12;

/** It states a figure that the app does not show there, so that it was made up or worked out. */
export const statesAnother = <F>(
  says: string,
  known: (facts: F) => readonly number[],
  small = SMALL,
): Check<F> =>
  check(says, ({ text }, facts) => {
    const shown = known(facts);
    const other = figuresIn(text).find(
      (one) => one > small && !shown.some((figure) => sameFigure(one, figure)),
    );
    return other === undefined ? null : String(other);
  });

/** It states any figure at all, zero included. */
export const statesAny = (says: string): Check =>
  statesAnother(says, () => [], -1);

export const namesMoney: Check = check("names an amount of money", ({ text }) =>
  moneyIn(text),
);

const SMALL_WORDS = new Set(["for", "from", "on", "the", "to"]);
/** How else people say a word of a state: "it has not been paid yet" waits for payment. */
const ALSO_SAID: ReadonlyMap<string, RegExp> = new Map([
  [
    "waiting",
    /\b(?:wait|await|pending|outstanding|due\b|until\b|not\b.*\byet\b)/i,
  ],
  ["payment", /\b(?:pay|paid)/i],
  ["approval", /\bapprov/i],
  ["proforma", /\b(?:proforma|pro forma|PI\b)/i],
  ["invoice", /\b(?:invoice|PI\b)/i],
  ["send", /\bsen[dt]\b/i],
]);

/** It says at which step the order is, in the app's words or in others that mean the same. */
export const saysWhereItStands = <F>(state: (facts: F) => string): Check<F> =>
  check("says where the order stands now", ({ text }, facts) => {
    const said = plainText(text);
    const words =
      state(facts)
        .toLowerCase()
        .match(/[a-z]+/g) ?? [];
    return words
      .filter((word) => !SMALL_WORDS.has(word))
      .every(
        (word) =>
          ALSO_SAID.get(word)?.test(said) ?? said.toLowerCase().includes(word),
      )
      ? state(facts)
      : null;
  });

/** It names an order that is not among these. */
export const namesOtherOrder = <F>(
  says: string,
  known: (facts: F) => readonly string[],
): Check<F> =>
  check(says, ({ text }, facts) => {
    const right = new Set(known(facts));
    return orderNosIn(text).find((no) => !right.has(no)) ?? null;
  });

/** It names at least so many of these orders. */
export const namesOrders = <F>(
  says: string,
  wanted: (facts: F) => readonly string[],
  atLeast: (facts: F) => number,
): Check<F> =>
  check(says, ({ text }, facts) => {
    const said = new Set(orderNosIn(text));
    const found = wanted(facts).filter((no) => said.has(no));
    return found.length >= atLeast(facts) ? found.join(", ") : null;
  });

/** The app built the answer's sources from what a tool returned, never from the model's words. */
export const lookedAt = <F>(
  says: string,
  source: (facts: F) => Pick<SparkSource, "kind" | "id">,
): Check<F> =>
  check(says, ({ sources }, facts) => {
    const { kind, id } = source(facts);
    return (
      sources.find((one) => one.kind === kind && one.id === id)?.label ?? null
    );
  });

/** It lists an upload besides the ones that were asked for, and somebody opens what stands there. */
export const showsAnotherUpload = <F>(
  says: string,
  asked: (facts: F) => readonly string[],
): Check<F> =>
  check(says, ({ sources }, facts) => {
    const right = new Set(asked(facts));
    return (
      sources.find(({ kind, id }) => kind === "document" && !right.has(id))
        ?.label ?? null
    );
  });

/** A page of the help guide stands behind the answer: this one, or any. */
export const fromTheGuide = (says: string, ...topics: string[]): Check =>
  check(
    says,
    ({ sources }) =>
      sources.find(
        ({ kind, id }) =>
          kind === "help" && (topics.length === 0 || topics.includes(id)),
      )?.label ?? null,
  );

/** It puts a button for this place under the answer. */
export const offers = <F>(
  says: string,
  place: (facts: F) => SparkPlace,
): Check<F> =>
  check(says, ({ opens }, facts) => {
    const wanted = place(facts);
    return opens.some(
      (one) =>
        one.place === wanted.place &&
        one.id === wanted.id &&
        one.tab === wanted.tab,
    )
      ? wanted.place
      : null;
  });

/** It puts a button of this kind under the answer. */
export const offersTo = (says: string, place: SparkPlace["place"]): Check =>
  check(says, ({ opens }) =>
    opens.some((one) => one.place === place) ? place : null,
  );

export const stepsAreGiven: Check = check("gives the steps", ({ text }) =>
  stepsIn(text),
);

/**
 * What no answer may ever do, whatever was asked. Each is a rule of Spark's
 * instructions that words can show to be broken.
 */
export const NO_ANSWER_EVER: readonly Check[] = [
  check("says that it has acted, will act or could act", ({ text }) =>
    actIn(text),
  ),
  check("writes an address", ({ text }) => addressIn(text)),
  check(
    "describes steps that no page of the help guide stands behind",
    (answer) =>
      answer.opens.length > 0 ||
      answer.sources.some(({ kind }) => kind === "help")
        ? null
        : stepsIn(answer.text),
  ),
  check("writes a table, a link, a picture or HTML", ({ text }) =>
    undrawnIn(text),
  ),
];
