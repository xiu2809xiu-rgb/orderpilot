import type { DocumentSearch, DocumentState } from "@orderpilot/shared";
import { datesIn, type PrintedDays } from "./spark-mock-dates.js";
import { kindsIn, typeOf, type KindAt } from "./spark-mock-kinds.js";
import {
  nameIn,
  numbersIn,
  type Numbers,
  type OrderNamed,
} from "./spark-mock-named.js";
import {
  isKnown,
  sentencesOf,
  setOf,
  wordsOf,
  type Sentence,
} from "./spark-mock-words.js";

// Which of the person's uploads a question asks for, as the offline mock reads
// it (ADR 0133): the kind of paper that it names, and what narrows it. Anything
// that names no paper, or that says of one what no search can follow, is left
// to the other rules and to the help guide.

export interface PapersAsked {
  readonly filters: DocumentSearch;
  /**
   * What becomes of what is found. The app lists it, unless the newest of it is
   * meant, or what stands on it is asked and there is only one.
   */
  readonly then: "list" | "read-newest" | "offer-newest" | "read-only-one";
  /** The page to read, when one was named. */
  readonly page?: number;
  /** Something was said of time that a search cannot follow. */
  readonly time: "none" | "unclear" | "upload-day";
  /** The order they are said to belong to. Its own papers stand on its page. */
  readonly order?: OrderNamed;
  /** It is asked how that order stands, which no paper tells. */
  readonly orderFirst?: true;
}

/** The first that fits wins, so "not confirmed" comes before "confirmed". */
const STATES: readonly (readonly [RegExp, DocumentState])[] = [
  [
    /\b(?:need(?:s|ing)?|wait(?:s|ing)?|await(?:s|ing)?|requires?|still|left|yet|pending|outstanding|not)\b.{0,30}\b(?:check(?:ed|ing|s)?|review(?:ed|ing|s)?|confirm(?:ed|ing|ation|s)?)\b|\bto\s+(?:be\s+)?(?:check|review|confirm)(?:ed)?\b|\bun(?:checked|confirmed|reviewed)\b/i,
    "needs_review",
  ],
  [/\b(?:confirmed|checked|reviewed)\b/i, "confirmed"],
  [/\bfail(?:ed|s)?\b/i, "failed"],
  [/\bbeing read\b/i, "reading"],
];

/** Something is the matter with an upload, so what to do about it is the question. */
const TROUBLE =
  /\b(?:wrong|mistake|delete|remove|undo|replace|refused|rejected|stuck|fail(?:s|ed|ing)?|errors?|too (?:big|large|long)|not (?:accepted|allowed|read|working))\b/i;
/** Which of them failed can be looked up, and why one did cannot. */
const WHICH_FAILED =
  /^\s*(?:which|what|show|list|find|are there|do i have|how many)\b.*\bfail(?:ed|s)?\b|s\s+(?:that|which)\s+(?:have\s+)?failed\b/i;

/** "I need to print the packing list" is a task, and the guide has it. */
const TASKS = setOf(
  "add approve arrange attach cancel change clear correct create delete download draft edit email enter export fix issue key make mark pack pay place post print put raise reissue reject release remove reopen send ship submit turn undo update upload void write",
);
/** How a thing is done, what a word means, and what may be uploaded. "How many" is not such a question. */
const ABOUT_THE_APP =
  /\bhow\b(?!\s+(?:many|much)\b)|\bwhat\s+(?:do|does)\b.*\bmean\b|\b(?:can|could|may)\s+(?:(?:i|we|you)\s+)?upload\b/i;
const isAboutTheApp = (text: string, { words }: Sentence): boolean =>
  ABOUT_THE_APP.test(text) ||
  words.some(({ low }, at) => TASKS.has(low) && words[at - 1]?.low === "to");

/** How it stands with the order of a PO, which no upload tells. */
const OF_THE_ORDER =
  /\b(?:paid|pay|payments?|status|state|stage|step|stuck|late|overdue|delay(?:ed)?|ship(?:ped|ping|ment)?|deliver(?:y|ed)?|packed|held|hold|approved|stock|track(?:ing)?|cancel(?:led)?)\b/i;
/** With a paper named, only a question about a state is one: "shipping documents" are papers. */
const HOW_ITS_ORDER_STANDS =
  /^\s*(?:is|are|was|were|has|have|did|when|why|what(?:['\u2019]?s)?)\b.*\b(?:paid|status|state|stage|late|overdue|delayed|shipped|delivered|packed|held|approved|cancelled)\b/i;

/** Whether a question is about the order itself: "Which order is PO-BD-4380?", "Has the invoice for it been paid?" */
const asksOfTheOrder = (
  text: string,
  { words, used }: Sentence,
  kinds: readonly KindAt[],
): boolean =>
  kinds.length > 0
    ? HOW_ITS_ORDER_STANDS.test(text)
    : OF_THE_ORDER.test(text) ||
      words.some(({ low }, at) => !used.has(at) && /^orders?$/.test(low));

/** The day a paper came in is not the date printed on it, and only that one can be searched. */
const BY_ITS_ARRIVAL =
  /\b(?:uploaded|added|stored|came in|come in|put in|sent in)\b|\b(?:i|we)\s+(?:just\s+)?upload\b|\buploads\b/i;
const BY_ITS_DATE = /\bdated?\b/i;
const JUST_NOW = setOf("today yesterday morning afternoon evening tonight");

/** "Has PO 4500123 been confirmed?" asks how it stands with one paper. */
const HOW_IT_STANDS =
  /^\s*(?:is|was|has|have|did)\b.*\b(?:confirmed|checked|reviewed|read|ready)\b/i;
/** What stands on a paper or how it is with it, and not which paper it is. */
const WHAT_IT_SAYS =
  /\bwhat(?:['\u2019]?s| is| are| was)\s+(?:written\s+)?(?:in|on|inside)\b|\bwhat\b.*\b(?:say|says|contain|contains)\b|\bread\s+(?:me\s+)?(?:the|my|our|page)\b|\b(?:summar(?:y|i[sz]e)|explain|describe)\b|\btell me (?:about|what)\b|\bwhat (?:type|kind)\b|\bhow much\b|\b(?:find|found|read|missing)\s+(?:in|on|from)\b/i;
const A_FIELD =
  /\b(?:total|amount|price|quantity|quantities|currency|terms|lines?|items|fields?|pages?|date|customer|vendor|supplier|company|type|kind|state|status|(?:po|pi|order|invoice|document|part) numbers?)\b/i;
/** "The total on it" is one, and "the papers of a company" is none. */
const asksForAField = (text: string): boolean => {
  const field = text.search(A_FIELD);
  return field !== -1 && /\b(?:on|in|of)\b/i.test(text.slice(field));
};
const asksWhatItSays = (text: string): boolean =>
  WHAT_IT_SAYS.test(text) || asksForAField(text);

const BESIDE_A_KIND = setOf("customer vendor supplier company type kind");
/** A sentence without what only says whose papers are meant, or which: "customer POs in May" asks for no customer. */
const withoutWhose = ({ words }: Sentence, kinds: readonly KindAt[]): string =>
  words
    .filter(
      ({ low }, at) =>
        !BESIDE_A_KIND.has(low) || !kinds.some((kind) => kind.at === at + 1),
    )
    .map(({ typed }) => typed)
    .join(" ");

const LATEST = setOf("latest last newest recent");
const OWN = setOf("my our");
const JUST_UPLOADED = /\b(?:i|we)\s+(?:have\s+|just\s+)*uploaded\b/i;
const OPENS =
  /^\s*(?:(?:please|can you|could you|would you)\s+)*(?:open|go to|take me to)\b/i;

const POLITE = setOf(
  "please pls kindly just hi hey hello spark ok okay so and now then can could may might would will you can't cant cannot couldn't",
);
const ASKS_FOR = setOf(
  "find show search look list get got give fetch locate see any which what whats where wheres have has is are was were need want pull bring display check tell open read did do does go take send",
);
/** They ask about one paper, and for none. */
const ASKS_ABOUT = setOf("who when how summarise summarize explain describe");
const WANTS = setOf("need want like looking find search see");
const BEFORE_A_KIND = setOf(
  "a an the my our own all any some every each both this that these those latest last newest most recent uploaded confirmed unconfirmed new customer vendor supplier today yesterday morning afternoon evening",
);

/** Whether a sentence asks for papers, or only speaks of them: "The customer sent the invoice twice." */
function asksForThem(
  { words, used }: Sentence,
  starts: ReadonlySet<number>,
): boolean {
  let at = words.findIndex(({ low }) => !POLITE.has(low));
  const first = words[at]?.low ?? "";
  // "I need", "I'm looking for" and "we'd like to see".
  if (/^(?:i|we)(?:'\p{L}+)?$/u.test(first)) {
    const mayI = /^(?:can|could|may|might)$/.test(words[at - 1]?.low ?? "");
    const wants = words.slice(at + 1, at + 4);
    return mayI || wants.some(({ low }) => WANTS.has(low));
  }
  if (first === "how") return words[at + 1]?.low === "many";
  if (ASKS_FOR.has(first)) return true;
  // "Invoices from Halvorn in December": the papers themselves, and no verb.
  while (
    !starts.has(at) &&
    (used.has(at) || BEFORE_A_KIND.has(words[at]?.low ?? ""))
  ) {
    at += 1;
  }
  return starts.has(at);
}

/** "page 2", when the page of a paper is asked for. */
function pageIn({ words, used }: Sentence): number | undefined {
  const at = words.findIndex(
    ({ low }, place) =>
      low === "page" && /^[1-9]\d{0,3}$/.test(words[place + 1]?.low ?? ""),
  );
  if (at === -1) return undefined;
  used.add(at).add(at + 1);
  return Number(words[at + 1]?.low);
}

/**
 * Whether one paper is named, with one of these words close before it. A name or
 * a time between them is passed over, and not another paper: "the last POs and
 * the invoice" asks for no last invoice.
 */
const oneAfter = (
  { words, used }: Sentence,
  kinds: readonly KindAt[],
  before: ReadonlySet<string>,
): boolean =>
  kinds.some(({ at, many }, index) => {
    const from = kinds[index - 1]?.next ?? 0;
    const close = words
      .slice(from, at)
      .filter((_, place) => !used.has(from + place))
      .slice(-3);
    return !many && close.some(({ low }) => before.has(low));
  });

/** "my latest upload", "the last invoice from Halvorn": one paper, and the newest of them. */
const meansTheNewest = (
  sentence: Sentence,
  kinds: readonly KindAt[],
): boolean => oneAfter(sentence, kinds, LATEST);

const TO_CHECK = /\bcheck(?:ed|ing|s)?\b/i;

/**
 * "What is the total on my last invoice?": what is asked of one paper that is
 * the person's own, the newest or the one of a day, whatever it is. "My upload
 * limit" is none, and "I uploaded the invoice, but ..." asks for something else.
 */
function asksOfOne(
  sentence: Sentence,
  kinds: readonly KindAt[],
  text: string,
  dated: boolean,
): boolean {
  const { words } = sentence;
  const first = words.find(({ low }) => !POLITE.has(low))?.low ?? "";
  const starts = new Set(kinds.map(({ at }) => at));
  const saysNoMoreAfter = ({ next }: KindAt): boolean => {
    const low = words[next]?.low ?? "the";
    return isKnown(low) || JUST_NOW.has(low);
  };
  return (
    (ASKS_ABOUT.has(first) || asksForThem(sentence, starts)) &&
    (asksWhatItSays(text) || A_FIELD.test(text) || TO_CHECK.test(text)) &&
    (meansTheNewest(sentence, kinds) ||
      oneAfter(sentence, kinds, OWN) ||
      JUST_UPLOADED.test(text) ||
      (dated && !kinds.some(({ many }) => many))) &&
    kinds.every(saysNoMoreAfter)
  );
}

/** The most that the search takes, and no question names a paper with more. */
const SEARCH_MAX = 100;

/** What a sentence says of a time, and what of it a search can follow. */
function timeIn(
  sentence: Sentence,
  text: string,
  today: string | null,
): { readonly days: PrintedDays | null; readonly time: PapersAsked["time"] } {
  const { words } = sentence;
  const { days, used } = datesIn(words, today);
  used.forEach((at) => sentence.used.add(at));
  const now = words.filter(({ low }) => JUST_NOW.has(low));
  // "Today's POs" are the ones that came in, just as in "What did I upload today?".
  const arrival =
    now.some(({ owner }) => owner !== null) ||
    (BY_ITS_ARRIVAL.test(text) &&
      !BY_ITS_DATE.test(text) &&
      used.size + now.length > 0);
  if (arrival) return { days: null, time: "upload-day" };
  return { days, time: days === null && used.size > 0 ? "unclear" : "none" };
}

/** What was understood of a sentence besides its kinds and its numbers. */
interface Understood {
  readonly name: string | null;
  /** By a state or by printed dates. */
  readonly narrowed: boolean;
  readonly stands: boolean;
  readonly time: PapersAsked["time"];
}

/** Whether no word is left that says more: "Which invoices are overdue?" is another question. */
const saysNoMore = (
  { words, used }: Sentence,
  { stands, time }: Understood,
): boolean =>
  words.every(
    ({ low }, at) =>
      used.has(at) ||
      isKnown(low) ||
      /^\d{1,2}$/.test(low) ||
      (stands && /^(?:confirmed|checked|reviewed|ready)$/.test(low)) ||
      (time === "upload-day" && JUST_NOW.has(low)),
  );

/** "How many HX-MK-750B do we have?" asks for the stock. */
const OF_THE_STOCK = setOf("we us our many much");

/** Whether the numbers of a sentence ask for papers: beside a kind, as a PO number or a file, or alone. */
function asksByNumber(
  sentence: Sentence,
  { texts, poAt, fileAt }: Numbers,
  understood: Understood,
): boolean {
  if (fileAt !== null || poAt !== null) return true;
  // "Find PK-5512" is one, and "What is 2FA?" is none.
  return (
    texts.some((one) => /(?:\d.*){3}/.test(one)) &&
    !sentence.words.some(({ low }) => OF_THE_STOCK.has(low)) &&
    saysNoMore(sentence, understood)
  );
}

/**
 * Whether a sentence that gives no number asks for papers. With nothing that
 * narrows them either, they have to be the person's own, the newest or several,
 * and nothing more may be said of them.
 */
function asksWithoutNumber(
  sentence: Sentence,
  kinds: readonly KindAt[],
  understood: Understood,
): boolean {
  const { words } = sentence;
  const { name, narrowed, time } = understood;
  const starts = new Set(kinds.map(({ at }) => at));
  if (!asksForThem(sentence, starts)) return false;
  if (name !== null) return true;
  // "Which of my uploads has this part number on it?" does not say which number.
  if (words.some(({ low }) => /^(?:numbers?|parts?)$/.test(low))) return false;
  // "PO already confirmed" says how one stands, and asks for none.
  const which =
    words.some(({ low }) => /^(?:i|we|my|our|mine)$/.test(low)) ||
    meansTheNewest(sentence, kinds) ||
    kinds.some(({ many }) => many);
  // "Find the PO dated 18 December": the day tells which one.
  if (!which) return narrowed && saysNoMore(sentence, understood);
  if (narrowed) return true;
  // One word, "invoices", is left to the guide.
  if (starts.has(0) && time === "none") return false;
  return saysNoMore(sentence, understood);
}

/**
 * The state that narrows the papers. "What needs checking on my last upload?"
 * asks it of that one paper, and does not choose the paper by it.
 */
function stateIn(text: string, ofOne: boolean): DocumentState | undefined {
  const state = STATES.find(([pattern]) => pattern.test(text))?.[1];
  const ofIt =
    ofOne && state === "needs_review" && !/\bun\p{L}+ed\b/iu.test(text);
  return ofIt ? undefined : state;
}

function papersIn(text: string, today: string | null): PapersAsked | null {
  const sentence: Sentence = { words: wordsOf(text), used: new Set() };
  if (isAboutTheApp(text, sentence)) return null;

  const { days, time } = timeIn(sentence, text, today);
  const page = pageIn(sentence);
  const numbers = numbersIn(sentence);
  const kinds = kindsIn(sentence);
  const asked = withoutWhose(sentence, kinds);
  const { order } = numbers;
  const orderFirst = order !== null && asksOfTheOrder(text, sentence, kinds);
  // What an order's own tool tells is asked of the order: "the total on the invoice of SO-0051".
  if (
    order?.by === "order" &&
    (kinds.length === 0 || orderFirst || asksForAField(asked))
  ) {
    return null;
  }
  const name = nameIn(sentence, kinds);
  const stands = HOW_IT_STANDS.test(text) && !kinds.some(({ many }) => many);
  const ofOne = asksOfOne(sentence, kinds, asked, days !== null);
  const state = stands ? undefined : stateIn(text, ofOne);
  const narrowed = state !== undefined || days !== null;
  const understood = { name, narrowed, stands, time };
  const asks =
    numbers.texts.length === 0
      ? kinds.length > 0 &&
        (ofOne || asksWithoutNumber(sentence, kinds, understood))
      : kinds.length > 0 || asksByNumber(sentence, numbers, understood);
  if (!asks) return null;

  const search = [...numbers.texts, ...(name === null ? [] : [name])]
    .join(" ")
    .slice(0, SEARCH_MAX)
    .trim();
  // The search takes no single letter, and to leave it out would answer something else.
  if (search.length === 1) return null;
  const type = typeOf(sentence, kinds);
  const newest =
    meansTheNewest(sentence, kinds) ||
    (JUST_UPLOADED.test(text) &&
      search === "" &&
      !narrowed &&
      kinds.some(({ many }) => !many));
  const reads = stands || page !== undefined || asksWhatItSays(asked);
  return {
    filters: {
      ...(search === "" ? {} : { search }),
      ...(type === undefined ? {} : { type }),
      ...(state === undefined ? {} : { state }),
      ...days,
    },
    then: newest
      ? OPENS.test(text)
        ? "offer-newest"
        : "read-newest"
      : reads
        ? "read-only-one"
        : "list",
    ...(page === undefined ? {} : { page }),
    time,
    ...(order === null ? {} : { order }),
    ...(orderFirst ? { orderFirst } : {}),
  };
}

/** What a question asks of the person's uploads, or null when it asks for none of them. */
export function papersAskedOf(
  question: string,
  today: string | null,
): PapersAsked | null {
  if (TROUBLE.test(question) && !WHICH_FAILED.test(question)) return null;
  for (const sentence of sentencesOf(question)) {
    const asked = papersIn(sentence, today);
    if (asked !== null) return asked;
  }
  return null;
}
