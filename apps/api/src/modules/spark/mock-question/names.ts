import type { KindAt } from "./kinds.js";
import { isHowMany, type NumberAt } from "./numbers.js";
import {
  DETERMINERS,
  isOpenAt,
  lowAt,
  PARTIES,
  setOf,
  use,
  type Place,
  type Sentence,
} from "./words.js";

// The companies a question names, as the offline mock reads it. A word with a
// capital is one where a company can stand. A word in small letters is only
// guessed to be one, because people type "invoices from quillon", and then the
// answer says what was searched and never that the paper is not there.

export interface NameAt {
  readonly at: number;
  readonly next: number;
  readonly text: string;
  /** How sure its place is, the surest first: of two that are not joined, the surer one is looked for. */
  readonly rank: number;
  readonly guessed: boolean;
}
/** A word behind "for" is as often what somebody wants a paper for, and "the stamped PO" is no company's. */
export const LEAST_SURE = 3;

/** Something of the trade or of a question, and so not the beginning of a company's name. */
const NOT_A_NAME = setOf(
  "order orders item items product products goods stock shipment shipments shipping delivery payment payments price prices amount total approval approvals review checking confirmation audit auditor auditors customs warehouse finance support logistics management manager approver approvers team boss staff colleague admin sales purchase export import air sea example reference free work job task tasks today yesterday tomorrow morning afternoon evening tonight day week month quarter year time dates page pages tablet phone computer email mail mailbox outlook whatsapp inbox folder drive desktop laptop zip excel erp type types kind kinds status state older newer later bigger smaller send sends sent emailed mailed forwarded shared line lines quantity overdue early mid late unpaid paid old oldest open draft missing duplicate wrong final original revised amended signed scanned printed empty blank other another several few more same different next first second third previous earlier current urgent whole full half commercial tax pieces pcs units cartons boxes usd sgd confirmed unconfirmed checked unchecked reviewed unreviewed unread pending failed waiting awaiting needing outstanding important big biggest small smallest large largest digital electronic matching unmatched related similar incoming outgoing complete incomplete processed attached linked internal external official nothing sorry hurry correct understood regards ta kthx customer customers vendor vendors supplier suppliers buyer buyers client clients company companies cancelled canceled approved rejected closed between among above below over under after before during through within outside inside behind beside near since until against across along around beyond per than like unlike",
);

/** Words of a company's name that are often typed in small letters: "Quillon trading pte ltd". */
const OF_A_COMPANY = setOf(
  "trading technology technologies systems solutions components computers electronics digital devices enterprise enterprises international distribution distributors group holdings industries logistics supplies services pte pvt ltd limited llc llp inc corp corporation co company plc gmbh sdn bhd fze fzco",
);
/** And these only with a capital: "Barrow Import Export", while "import documents" are papers. */
const OF_A_WRITTEN_ONE = setOf(
  "air sea import export sales shipping product products commercial electronic first",
);
/** A company may have one of them in its name, and most have not: "the POs from India". */
const PLACES = setOf(
  "india indian sri lanka lankan bangladesh bangladeshi pakistan pakistani nepal nepali nepalese maldives maldivian uae emirates dubai vietnam vietnamese indonesia indonesian malaysia malaysian singapore singaporean middle east south asia asian colombo dhaka mumbai chennai delhi karachi lahore kathmandu hanoi jakarta sharjah",
);
/** "Barrow and Sons" is one company, and "Quillon and Barrow" are two. */
const AFTER_AND = setOf(
  "sons son co company brothers bros partners associates",
);
/** No company in the lists has a name of more words. */
const NAME_WORDS_MAX = 6;

/** "Translate invoices" and "Check Quillon's PO" say what to do with them, and no company begins with such a word. */
const ACTS = setOf(
  "accept add amend analyse analyze answer approve archive arrange ask assign attach audit block browse calculate call cancel change chase check clean clear close collect combine compare complete confirm contact convert copy correct count create decline deliver describe dig dispatch download draft drop duplicate edit email enter escalate examine explain export extract file fill filter finish fix flag follow forward generate grab group hand handle hide highlight hold ignore import inspect investigate issue keep label link log mail make manage mark match merge modify move notify organise organize pack pass pay pick place post postpone prepare present print process produce publish push put query raise recheck reconcile redo refuse regenerate register reject release remind rename reopen repeat replace reply request reschedule resend resolve restore resubmit return reverse review revise save schedule send share ship sign skip sort split stamp start stop submit sum summarise summarize suspend tag take test tick trace track transfer translate turn unlock update upload use validate verify void withdraw write",
);

const mayBeName = (sentence: Sentence, at: number): boolean => {
  const low = lowAt(sentence, at);
  return (
    isOpenAt(sentence, at) &&
    !NOT_A_NAME.has(low) &&
    !isHowMany(low) &&
    !low.endsWith("n't")
  );
};
const isWrittenAt = (sentence: Sentence, at: number): boolean =>
  sentence.words[at]?.capital === true && mayBeName(sentence, at);
/** "Check Quillon's PO", and not "Print Solutions' PO": whether a question begins with what somebody wants done. */
const beginsWithAct = (sentence: Sentence, at: number): boolean =>
  at === 0 &&
  ACTS.has(lowAt(sentence, at)) &&
  mayBeName(sentence, at + 1) &&
  !OF_A_COMPANY.has(lowAt(sentence, at + 1));

/** The place after a name that begins at `start`, at a comma at the latest. */
function endOfWritten(sentence: Sentence, start: number): number {
  const { words, used } = sentence;
  const isPart = (at: number): boolean => {
    const low = lowAt(sentence, at);
    const isOfOne =
      OF_A_COMPANY.has(low) ||
      (words[at]?.capital === true && OF_A_WRITTEN_ONE.has(low));
    return isWrittenAt(sentence, at) || (!used.has(at) && isOfOne);
  };
  let end = start + 1;
  while (end - start < NAME_WORDS_MAX && words[end - 1]?.ends !== true) {
    const [link, then] = [lowAt(sentence, end), lowAt(sentence, end + 1)];
    const isLinked =
      (/^(?:&|of)$/.test(link) && isWrittenAt(sentence, end + 1)) ||
      (/^(?:and|&)$/.test(link) && AFTER_AND.has(then));
    if (!isLinked && !isPart(end)) break;
    end += isLinked ? 2 : 1;
  }
  return end;
}

/** "From quillon unsigned", "due this month", "totalling 5000 USD": said of the paper, behind the company. */
const IS_SAID_BEHIND = /^(?:due|ready|worth|held)$|(?:ed|ing)$/;

/** Without an article or a word of the trade in it, and not across a comma. */
function endOfGuessed(sentence: Sentence, start: number): number {
  let end = start + 1;
  while (sentence.words[end - 1]?.ends !== true) {
    const low = lowAt(sentence, end);
    const isAndSons =
      /^(?:and|&)$/.test(low) && AFTER_AND.has(lowAt(sentence, end + 1));
    const isPart =
      (mayBeName(sentence, end) && !IS_SAID_BEHIND.test(low)) ||
      (isOpenAt(sentence, end) && OF_A_COMPANY.has(low));
    if (!isAndSons && !isPart) break;
    end += isAndSons ? 2 : 1;
  }
  return end;
}

/** Whether a company in small letters may end before a place: "from quillon trading for the meeting". */
export function mayEndName(sentence: Sentence, at: number): boolean {
  let start = at - 1;
  while (OF_A_COMPANY.has(lowAt(sentence, start))) start -= 1;
  return (
    mayBeName(sentence, start) &&
    /^(?:from|of)$/.test(lowAt(sentence, start - 1))
  );
}

/** "Did somebody reread quillon's invoices?": the owner is the last word, with what goes on with it. */
function startOfOwner(sentence: Sentence, at: number, next: number): number {
  let start = next - 1;
  while (start > at && OF_A_COMPANY.has(lowAt(sentence, start))) start -= 1;
  return start;
}

const ARTICLES = setOf("the a an my our your his her their this that");
const BESIDES = setOf(
  "for by with about on at via mention mentions mentioning contain contains containing naming called named has have under against regarding concerning",
);
/** What a company does with a paper of its own. */
const SENDS = setOf(
  "send sends sent give gives gave issue issues issued make makes made raise raises raised write writes wrote email emailed forward forwarded ship shipped",
);
/** "Sent to Quillon" and "the invoice to Quillon", and neither "posted to Business Central" nor "a shipment to India". */
const TAKES_TO = setOf(
  "send sent ship shipped deliver delivered issue issued address addressed bill billed invoiced email emailed mailed forward forwarded sold made belong belongs belonging relate relates related relating refer refers referring",
);
/** What somebody of ours does with a paper: "confirmed by Priya". */
const DONE_BY_US =
  /^(?:(?:un)?(?:check|confirm|review)|approv|upload|add|enter|scann|handl|process)ed$/;
const STANDS_BETWEEN = setOf("latest last newest recent new -");
const IS_DONE = /^(?:un)?(?:check|confirm|review)ed$/;

/** The place of the word that leads to a name, past "our customer" and "the". */
function leadOf(sentence: Sentence, at: number): number {
  const isPast = (low: string): boolean =>
    PARTIES.has(low) || ARTICLES.has(low);
  let lead = at - 1;
  while (isPast(lowAt(sentence, lead))) lead -= 1;
  return lead;
}

/** Whether a kind of paper comes next: "Quillon's latest invoice". */
function isBeforeKind(
  sentence: Sentence,
  kinds: readonly KindAt[],
  next: number,
  isPast: (at: number) => boolean = () => false,
): boolean {
  const isKind = (place: number): boolean =>
    kinds.some((kind) => kind.at === place);
  let at = next;
  while (
    STANDS_BETWEEN.has(lowAt(sentence, at)) ||
    IS_DONE.test(lowAt(sentence, at)) ||
    // "Quillon's December PO"
    (sentence.used.has(at) && !isKind(at)) ||
    isPast(at)
  ) {
    at += 1;
  }
  return isKind(at);
}

/** Where "their latest invoice" and "the invoices from them" say that the papers are somebody's, or null. */
export function theirsAt(sentence: Sentence, kind: KindAt): Place | null {
  let at = kind.at - 1;
  while (STANDS_BETWEEN.has(lowAt(sentence, at))) at -= 1;
  if (/^(?:their|its|his|her)$/.test(lowAt(sentence, at))) {
    return { at, next: at + 1 };
  }
  const from = sentence.words.findIndex(
    ({ low }, place) =>
      place >= kind.next &&
      low === "from" &&
      /^(?:them|him|her)$/.test(lowAt(sentence, place + 1)),
  );
  return from === -1 ? null : { at: from, next: from + 2 };
}

/** "Quillon wants their invoice again": it is the paper of the one who was named last before it. */
function ownsTheNext(
  sentence: Sentence,
  kinds: readonly KindAt[],
  next: number,
): boolean {
  const kind = kinds.find(({ at }) => at >= next);
  const theirs = kind === undefined ? null : theirsAt(sentence, kind);
  if (theirs === null) return false;
  return ![...sentence.words.keys()]
    .slice(next, theirs.at)
    .some((place) => isWrittenAt(sentence, place));
}

/** How sure it is that a name stands from `at` to `next`, the surest first, or null when none can. */
function rankOf(
  sentence: Sentence,
  kinds: readonly KindAt[],
  numbers: readonly NumberAt[],
  at: number,
  next: number,
): number | null {
  const { words, used, silent } = sentence;
  const lead = leadOf(sentence, at);
  const low = lowAt(sentence, lead);
  if (/^(?:from|of)$/.test(low)) return 1;
  if (low === "by" && DONE_BY_US.test(lowAt(sentence, lead - 1))) return null;
  // "Customer: Quillon" and ", vendor is Halvorn", and not "our customer Quillon wants"
  const what = lowAt(sentence, at - 1) === "is" ? at - 2 : at - 1;
  const beginsWithIt = what === 0 || words[what - 1]?.ends === true;
  if (PARTIES.has(lowAt(sentence, what)) && beginsWithIt) return 1;
  // By its capital alone the first word of a sentence is no name.
  const isOwner = (words[next - 1]?.owner ?? null) !== null;
  const isMore = at > 0 || next > 1 || isOwner;
  const isSaidOfKind = (place: number): boolean =>
    isOpenAt(sentence, place) && words[place]?.capital !== true;
  const isBefore =
    isBeforeKind(sentence, kinds, next, isSaidOfKind) ||
    numbers.some((one) => one.at === next);
  if (isMore && isBefore) return 2;
  // "Invoices Dec 2026 Quillon" and "PO 4500123 Quillon"
  let from = at;
  while (used.has(from - 1) && words[from - 1]?.ends !== true) from -= 1;
  const isBehindKind =
    kinds.some((kind) => kind.next === at) ||
    [...kinds, ...numbers].some((one) => one.at >= from && one.next <= at);
  const isWhole =
    words[next] === undefined ||
    used.has(next) ||
    silent.has(next) ||
    words[next - 1]?.ends === true;
  if (isBehindKind && isWhole) return 2;
  // "Did Quillon send a PO?" and "does Quillon have an invoice?"
  const does = lowAt(sentence, next);
  if (kinds.length > 0 && (SENDS.has(does) || /^ha(?:ve|s|d)$/.test(does))) {
    return 2;
  }
  // "PO 4500123 for Priya" says who wants it: the number has said which one.
  if (low === "for" && numbers.some((one) => one.next === lead)) return null;
  if (BESIDES.has(low)) return LEAST_SURE;
  const isSent =
    low === "to" &&
    (kinds.some((kind) => kind.next === lead) ||
      [lead - 1, lead - 2].some((one) => TAKES_TO.has(lowAt(sentence, one))));
  return isSent || ownsTheNext(sentence, kinds, next) ? 2 : null;
}

/** "Quillon" in "Quillon's", and every other word as it was typed. */
function nameOf(
  { words }: Sentence,
  at: number,
  next: number,
): Pick<NameAt, "at" | "next" | "text"> {
  const own = words.slice(at, next);
  const text = own
    .map(({ typed, owner }, index) =>
      index === own.length - 1 ? (owner ?? typed) : typed,
    )
    .join(" ");
  return { at, next, text };
}

type Ranked = Omit<NameAt, "rank"> & { readonly rank: number | null };

/**
 * Whether only a comma or an "and" stands between two names. The first word of
 * the next sentence has its capital anyway, so it is one when it stands alone:
 * "From Quillon. Barrow?", and not "From Quillon. Working on it."
 */
function areJoined(
  sentence: Sentence,
  one: Ranked | undefined,
  two: Ranked | undefined,
  begins: number,
): boolean {
  if (one === undefined || two === undefined) return false;
  const isAlone =
    two.next - two.at > 1 ||
    sentence.words[two.next - 1]?.owner !== null ||
    /^(?:|too|also|as|and|or|please|pls)$/.test(lowAt(sentence, two.next));
  if (two.at === begins && begins > 0 && !isAlone) return false;
  return one.next === two.at
    ? sentence.words[one.next - 1]?.ends === true
    : one.next === two.at - 1 &&
        /^(?:and|or|&)$/.test(lowAt(sentence, one.next));
}

/** "Quillon and Barrow", "Quillon, Barrow or Selvaran": what makes one of them a name makes them all. */
function joined(
  sentence: Sentence,
  runs: readonly Ranked[],
  begins: number,
): readonly NameAt[] {
  const names: NameAt[] = [];
  for (const [index, run] of runs.entries()) {
    const last = names.at(-1);
    const next = runs.slice(index + 1).find((one) => one.rank !== null);
    // "Quillon, Dhaka" is one company and where it is.
    const isItsPlace = run.guessed && last?.guessed === false;
    const isSecond = areJoined(sentence, last, run, begins) && !isItsPlace;
    const before = isSecond ? last?.rank : undefined;
    const isFirst = areJoined(sentence, run, runs[index + 1], begins);
    const after = isFirst ? next?.rank : undefined;
    const rank = run.rank ?? before ?? after ?? null;
    if (rank !== null) names.push({ ...run, rank });
  }
  for (const { at, next } of names) use(sentence, at, next);
  return names;
}

/** "Quillon is asking for it": who a sentence speaks of first, or null when that is nobody's name. */
export function whoBegins(sentence: Sentence): string | null {
  if (!isWrittenAt(sentence, 0) || beginsWithAct(sentence, 0)) return null;
  const next = endOfWritten(sentence, 0);
  const does =
    /^(?:is|are|was|has|keeps?|ask(?:s|ed)|needs|wants|call(?:s|ed)|says|said|requested)$/;
  return does.test(lowAt(sentence, next))
    ? nameOf(sentence, 0, next).text
    : null;
}

/** The companies that are written with a capital, in their order. The next sentence begins at `begins`, when two are read together. */
export function namesIn(
  sentence: Sentence,
  kinds: readonly KindAt[],
  numbers: readonly NumberAt[],
  begins: number,
): readonly NameAt[] {
  const runs: Ranked[] = [];
  let at = 0;
  while (at < sentence.words.length) {
    const isName = isWrittenAt(sentence, at) && !beginsWithAct(sentence, at);
    const next = isName ? endOfWritten(sentence, at) : at + 1;
    if (isName) {
      const rank = rankOf(sentence, kinds, numbers, at, next);
      const guessed = sentence.words
        .slice(at, next)
        .every(({ low }) => PLACES.has(low));
      runs.push({ ...nameOf(sentence, at, next), rank, guessed });
    }
    at = next;
  }
  return joined(sentence, runs, begins);
}

const SEARCHES = setOf(
  "find show list get got give search look see view any there have need want fetch locate retrieve open check review share which where",
);
/** Only the form of "translate invoices" and of "mostly invoices" is that of "quillon invoices". */
const mayNotLead = (low: string): boolean =>
  ACTS.has(low) || low.endsWith("ly");

/** How sure a place for a name in small letters is. Behind an article there is none: "for the meeting". */
function guessOf(
  sentence: Sentence,
  kinds: readonly KindAt[],
  isAsked: boolean,
  { at, next }: Pick<NameAt, "at" | "next">,
): number | null {
  const isOwner = (sentence.words[next - 1]?.owner ?? null) !== null;
  // "The PI halvorn sent us"
  const isSender = kinds.some((kind) => kind.next === at);
  if (isSender && SENDS.has(lowAt(sentence, next))) return 1;
  // "The stamped PO" is one that somebody stamped.
  const isBefore =
    isBeforeKind(sentence, kinds, next) &&
    !lowAt(sentence, next - 1).endsWith("ed");
  if (isBefore && isOwner) return 1;
  const isParty = PARTIES.has(lowAt(sentence, at - 1));
  const lead = isParty ? leadOf(sentence, at) : at - 1;
  const low = lowAt(sentence, lead);
  if (/^(?:from|of)$/.test(low)) return 1;
  if (low === "by" && SENDS.has(lowAt(sentence, lead - 1))) return 1;
  if (isBefore && isAsked) return ARTICLES.has(low) ? LEAST_SURE : 2;
  return low === "for" ? LEAST_SURE : null;
}

/**
 * The words in small letters that may be a company: straight behind "from", "of"
 * or "for", or straight before the kind. The last is the one way to ask that
 * says so little that nothing else may be unexplained.
 */
export function guessedIn(
  sentence: Sentence,
  kinds: readonly KindAt[],
): readonly NameAt[] {
  const { words } = sentence;
  // "Find quillon invoices" and "the quillon invoice", and not "will this app save invoices"
  const first = words.findIndex(({ low }) => !DETERMINERS.has(low));
  const isAsked =
    words.some(({ low }) => SEARCHES.has(low)) ||
    (mayBeName(sentence, first) &&
      !mayNotLead(lowAt(sentence, first)) &&
      isBeforeKind(sentence, kinds, endOfGuessed(sentence, first)));
  const runs: Ranked[] = [];
  let at = 0;
  while (at < words.length) {
    if (!mayBeName(sentence, at) || beginsWithAct(sentence, at)) {
      at += 1;
      continue;
    }
    const next = endOfGuessed(sentence, at);
    const isOwner = (words[next - 1]?.owner ?? null) !== null;
    const start = isOwner ? startOfOwner(sentence, at, next) : at;
    const rank = guessOf(sentence, kinds, isAsked, { at: start, next });
    runs.push({ ...nameOf(sentence, start, next), rank, guessed: true });
    at = next;
  }
  const isUnsure = runs.every(
    ({ rank }) => rank === null || rank === LEAST_SURE,
  );
  const open = [...words.keys()].filter((one) => isOpenAt(sentence, one));
  const explained = runs.filter(({ rank }) => rank !== null);
  const isMore =
    open.length > explained.reduce((sum, one) => sum + one.next - one.at, 0);
  return isUnsure && isMore ? [] : joined(sentence, runs, 0);
}
