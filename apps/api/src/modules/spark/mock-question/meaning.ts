import { asidesIn } from "./asides.js";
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
  meansTheNewest,
  saysJustUploaded,
  startsUnknown,
  withoutWhose,
} from "./asking.js";
import type { KindAt } from "./kinds.js";
import { passWhatLeads } from "./left-over.js";
import {
  guessedIn,
  LEAST_SURE,
  namesIn,
  theirsAt,
  type NameAt,
} from "./names.js";
import type { Read } from "./reading.js";
import { passRelations } from "./relations.js";
import { isTurnedRound, stateIn, type StateAt } from "./states.js";
import { timeIn, type DatedAt, type TimeAsked } from "./times.js";
import { orderOf } from "./wishes.js";
import { isOpenAt, leaveOut, lowAt, pass, type Place } from "./words.js";

// What a sentence says of the papers that it names, as the offline mock reads
// it, and whether it asks for them or only speaks of them.

/** What is known of a sentence that is read together with the one before it. */
export interface Before {
  /** It asks, whatever it begins with. */
  readonly isAsked: boolean;
  /** So many words at its beginning only tell something: "Quillon is on the phone." */
  readonly story: number;
  /** The place where the second sentence begins. */
  readonly begins: number;
}
export const ALONE: Before = { isAsked: false, story: 0, begins: 0 };

/** What a sentence says of the papers that it names. */
export interface Meaning extends Read {
  /** As it was typed, without the reason behind it. */
  readonly said: string;
  readonly names: readonly NameAt[];
  readonly dated: readonly DatedAt[];
  readonly time: TimeAsked["time"];
  readonly states: readonly StateAt[];
  /** A printed date is said that can be searched by. */
  readonly isDated: boolean;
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
  /** "Their invoices", and nobody is named. */
  readonly isOfSomebody: boolean;
}

/** "Anything from Quillon" is papers, and "anything" is not. */
export const areVague = (kinds: readonly KindAt[]): boolean =>
  kinds.every(({ vague }) => vague === true);

/**
 * What is meant, or null when it is not for these rules: a question about the
 * app or an order, one that says "not", and a verb that none of them knows. Each
 * step marks the words that it understood, and the next one reads the rest.
 */
export function meaningOf(
  read: Read,
  today: string | null,
  { isAsked, story, begins }: Before,
): Meaning | null {
  const { sentence, times, page, numbers, kinds, only } = read;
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
  const { dated, time } = timeIn(sentence, times, kinds, asides, today);
  const isDated = dated.some(({ days }) => days !== null);
  const written = namesIn(sentence, kinds, numbers, begins);
  const named = [...kinds, ...numbers, ...written];
  const isMeant = ({ at }: Place): boolean => at > (only?.at ?? -1);
  const standing = stateIn(sentence, named.filter(isMeant), {
    kinds: kinds.filter(isMeant),
    isOne: !kinds.some(({ many }) => many),
    isNarrowed: numbers.length + written.length > 0,
  });
  const isDenied = isTurnedRound(sentence) || lowAt(sentence, 0) === "why";
  if (isDenied && !orderFirst) return null;

  passRelations(sentence, { kinds, numbers, names: written, times: when });
  // As a word of some papers "open" says how they stand: "my open POs".
  const stillOpen = kinds
    .filter(({ at, many }) => many && lowAt(sentence, at - 1) === "open")
    .map(({ at }) => ({ at: at - 1, next: at }));
  leaveOut(sentence, stillOpen);
  const opens = stillOpen.length === 0 && asksToOpen(said);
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
  // "Their invoices", and nobody is named before them, nor another paper.
  const [firstKind] = kinds;
  const theirs =
    firstKind === undefined || names.length + numbers.length > 0
      ? null
      : theirsAt(sentence, firstKind);
  if (theirs !== null) leaveOut(sentence, [theirs]);
  const saysWhich =
    isDated || names.length + numbers.length + standing.states.length > 0;
  // "Quillon says the packing list is missing. Do we have it?": nothing that is
  // told may be passed over, when nothing else says which papers are meant.
  if (saysWhich) pass(sentence, 0, story);
  if (startsUnknown(sentence, names)) return null;
  // "Check the PO 4500123 from quillon": beside a number, whose it is can only be named.
  const whose = [...words.keys()].filter(
    (at) => lowAt(sentence, at - 1) === "from" && isOpenAt(sentence, at),
  );
  for (const at of whose) sentence.left.add(at);
  const isUnknown =
    stillOpen.length > 0 ||
    whose.length > 0 ||
    [...words.keys()].some(
      (at) => isOpenAt(sentence, at) && !sentence.left.has(at),
    );
  const isRequest =
    isAsked ||
    asksForThem(sentence, kinds) ||
    (names.length > 0 && asksAbout(sentence));
  passWhatLeads(sentence, Math.min(...named.map(({ at }) => at)));

  const ofOne = asksOfOne(sentence, kinds, {
    text: asked,
    isRequest,
    isDated,
  });
  // "What needs checking on my last upload?" does not choose the paper by it.
  const isOfIt =
    ofOne &&
    standing.states.some(({ state }) => state === "needs_review") &&
    !standing.chooses;
  const states = isOfIt ? [] : standing.states;
  const isAnyOne =
    !isDated && names.length + numbers.length + states.length === 0;
  const isNewest =
    meansTheNewest(sentence, kinds) ||
    (saysJustUploaded(said) && isAnyOne && kinds.some(({ many }) => !many));
  return {
    ...read,
    said,
    names,
    dated,
    time,
    states,
    isDated,
    isChosen: standing.chooses || isDated,
    orderFirst,
    isRequest,
    ofOne,
    isNewest,
    reads: page !== undefined || asksWhatItSays(asked),
    stands: standing.stands,
    opens,
    hasPurpose: asides.size > 0,
    isUnknown,
    isOfSomebody: theirs !== null,
  };
}

/** Whether the papers are asked for, and not only spoken of. */
export function areAskedFor(meant: Meaning): boolean {
  const { sentence, said, numbers, kinds, names, isDated, states } = meant;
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
  const isNarrowed = isDated || states.length > 0;
  if (meant.isOfSomebody && !isNarrowed) return false;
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
