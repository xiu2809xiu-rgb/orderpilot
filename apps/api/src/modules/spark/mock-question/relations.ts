import {
  isSentToMe,
  isSmall,
  lowAt,
  PARTIES,
  pass,
  SENDS,
  setOf,
  SUBJECTS,
  type Place,
  type Sentence,
} from "./words.js";

// The words that only join a paper to what names it, as the offline mock reads
// them: "the packing list that goes with PO 4500123". They say no more than the
// two do, so an answer is silent on them. Anywhere else the same words may be a
// condition or a paper of their own, and then they are left for the answer to
// name: "a quote for PO 4500123", "the attached invoice".

const RELATES = setOf(
  "against under regarding concerning belong belongs belonging related relating mention mentions mentioning contain contains containing include includes including",
);

/** These join only between a paper and what names it. */
const JOINS = setOf(
  "go goes going along match matches matching refer refers referring relate relates correspond corresponds corresponding accompany accompanies accompanying attached linked connected tied associated addressed pertain pertains pertaining follow follows following behind quote quotes quoting carry carries carrying cover covers covering bear bears bearing show shows lists state states stating",
);
/** Whether a word can join a paper to what names it: "the invoice that mentions PO 4500123". */
export const mayJoin = (low: string): boolean =>
  RELATES.has(low) || JOINS.has(low);
/** "With reference to", "on record for", "in connection with". */
const JOINS_BEHIND = setOf(
  "reference relation respect regard regards connection record",
);
/** Behind one of these a word is a thing, or says what one is like: "with quotes", "the attached PO". */
const BEFORE_A_THING = setOf(
  "the a an my our your his her their its for with of from on in about by to",
);

/** What a sentence names, and where. */
export interface NamedPlaces {
  readonly kinds: readonly Place[];
  readonly numbers: readonly Place[];
  readonly names: readonly Place[];
  readonly times: ReadonlySet<number>;
}

/** Whether the word at a place joins a paper before it to the number or the company behind it, with only small words between. */
function joins(
  sentence: Sentence,
  at: number,
  { kinds, numbers, names }: NamedPlaces,
): boolean {
  const [low, before] = [lowAt(sentence, at), lowAt(sentence, at - 1)];
  const isOne = JOINS_BEHIND.has(low)
    ? /^(?:with|in|as|on)$/.test(before)
    : JOINS.has(low) && !BEFORE_A_THING.has(before);
  // "Which are quotes", and "which are attached"; "what quotes have I got"
  const isThing =
    (/^(?:is|are|was|were)$/.test(before) && !/(?:ing|ed|behind)$/.test(low)) ||
    /^(?:is|are|was|were|has|have|do|does|did)$/.test(lowAt(sentence, at + 1));
  if (!isOne || isThing) return false;
  const isLink = (place: number): boolean =>
    isSmall(lowAt(sentence, place)) &&
    !/^(?:and|or|&)$/.test(lowAt(sentence, place));
  const named = [...numbers, ...names];
  // "PO 4500123 and the invoice that goes with it"
  const isIt = (place: number): boolean =>
    /^(?:it|them)$/.test(lowAt(sentence, place)) &&
    named.some(({ next }) => next < at);
  let start = at;
  while (![...kinds, ...named].some(({ next }) => next === start)) {
    if (!isLink(start - 1)) return false;
    start -= 1;
  }
  let end = at + 1;
  while (!named.some((one) => one.at === end) && !isIt(end)) {
    const isBetween =
      isLink(end) ||
      /^orders?$/.test(lowAt(sentence, end)) ||
      PARTIES.has(lowAt(sentence, end));
    const kind = kinds.find((one) => one.at === end);
    if (kind === undefined && !isBetween) return false;
    end = kind?.next ?? end + 1;
  }
  return true;
}

/** Passes over the words that say no more than what is named beside them. */
export function passRelations(sentence: Sentence, places: NamedPlaces): void {
  const { kinds, numbers, names, times } = places;
  /** What is named next, past small words: "related to PO 4500123". */
  const leadsTo = (at: number, named: readonly Place[]): boolean => {
    let place = at + 1;
    const isNamedHere = (): boolean => named.some((one) => one.at === place);
    while (
      !isNamedHere() &&
      (isSmall(lowAt(sentence, place)) ||
        /^orders?$/.test(lowAt(sentence, place)) ||
        RELATES.has(lowAt(sentence, place)) ||
        PARTIES.has(lowAt(sentence, place)))
    ) {
      place += 1;
    }
    return isNamedHere();
  };
  const isBehind = (at: number): boolean =>
    names.some(({ next }) => next === at);
  const isNamed = numbers.length + names.length > 0;
  const asksWho = sentence.words.some(
    ({ low }) => low === "who" || PARTIES.has(low),
  );
  for (const [at, { low }] of sentence.words.entries()) {
    if (sentence.used.has(at)) continue;
    if (PARTIES.has(low)) {
      if (isNamed) pass(sentence, at);
      // "Vendor invoices": the app has invoices, and no search tells whose kind they are.
      else if (kinds.some((kind) => kind.at === at + 1)) sentence.left.add(at);
      continue;
    }
    const next = lowAt(sentence, at + 1);
    const before = lowAt(sentence, at - 1);
    // "For order SO-0051" and "the Quillon order"
    const isOrder =
      /^orders?$/.test(low) &&
      (leadsTo(at, [...numbers, ...names]) || isBehind(at));
    // "Under 2000 USD"
    const isOver = /\d/.test(next) && !sentence.used.has(at + 1);
    const isRelation =
      (isNamed && RELATES.has(low) && !isOver) ||
      isOrder ||
      joins(sentence, at, places) ||
      // "With the reference PK-5512"
      (low === "reference" && numbers.some((one) => one.at === at + 1));
    // "Quillon asked for their invoice", "Quillon is still chasing us for it"
    const isWanting =
      /^(?:ask(?:s|ed|ing)?|request(?:s|ed|ing)?|chas(?:es|ed|ing))$/.test(
        low,
      ) &&
      /^(?:for|about|us|me)$/.test(next) &&
      names.some((one) => one.next <= at);
    // "The files we hold for Quillon", and not "on hold"; "made out to Quillon"
    const isHeld =
      (low === "hold" && SUBJECTS.has(before)) ||
      (low === "out" && before === "made");
    const isWholeList =
      /^(?:full|complete|entire|whole)$/.test(low) && next === "list";
    const isSent =
      isSentToMe(sentence, at) ||
      (SENDS.has(low) &&
        (/^(?:me|us|you|it|them)$/.test(next) ||
          before === "who" ||
          (/^(?:was|were)$/.test(before) &&
            /^(?:i|we)$/.test(lowAt(sentence, at - 2))) ||
          (isNamed && (PARTIES.has(before) || SUBJECTS.has(before))) ||
          times.has(at + 1) ||
          isBehind(at) ||
          leadsTo(at, names) ||
          (asksWho && leadsTo(at, [...numbers, ...kinds]))));
    // "My last 3 invoices", "the last few POs"
    const isCount =
      /^(?:\d{1,3}|few|couple|several)$/.test(low) &&
      kinds.some((one) => one.at === at + (next === "of" ? 2 : 1));
    // "My most recent file", and not "who sent the most invoices"
    const isMost = low === "most" && /^(?:recent|of)$/.test(next);
    // "Did I not upload one before?"
    const isEarlier = low === "before" && next === "";
    // "Where did PO 4500123 go?"
    const isGone = isNamed && /^(?:go|gone|went|happen(?:s|ed)?)$/.test(low);
    // "Find PO 4500123 and open it": each row of the list opens its paper.
    const isOpened = low === "open" && /^(?:it|them|that)$/.test(next);
    const says =
      isEarlier ||
      isRelation ||
      isSent ||
      isHeld ||
      isWanting ||
      isGone ||
      isOpened;
    if (says || isCount || isMost || isWholeList) pass(sentence, at);
  }
}
