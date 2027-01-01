import type { KindAt } from "./kinds.js";
import type { NumberAt } from "./numbers.js";
import {
  isOpenAt,
  isSentAway,
  isSentToMe,
  isSmall,
  lowAt,
  SENDS,
  setOf,
  type Place,
  type Sentence,
} from "./words.js";

// How a question asks, as the offline mock reads it. The same words ask for a
// paper, for what stands on it, for how its order stands, or for how a thing is
// done, and only the first two are for the uploads.

/** Something is the matter with an upload, so what to do about it is the question. */
const TROUBLE =
  /\b(?:wrong|mistake|problems?|delete|remove|undo|replace|refused|rejected|stuck|fail(?:s|ed|ing)?|errors?|too (?:big|large|long)|not (?:accepted|allowed|read|working))\b/i;
/** Which of them failed can be looked up, and why one did cannot. */
const WHICH_FAILED =
  /^\s*(?:which|what|show|list|find|are there|(?:do|did|have|has) (?:i|we|any)|how many)\b.*\bfail(?:ed|s)?\b|s\s+(?:that|which)\s+(?:have\s+)?failed\b/i;
export const isInTrouble = (question: string): boolean =>
  TROUBLE.test(question) && !WHICH_FAILED.test(question);

/** "Got enough KV-DP-144 to cover a PO for 200 pcs?" */
const OF_STOCK = /\b(?:enough|stock|on hand)\b/i;
/** "I need to print the packing list" is a task, and the guide has it. */
const TASKS = setOf(
  "add approve arrange attach cancel change clear correct create delete download draft edit email enter export fix generate issue key make mark pack pay place post prepare print produce put raise reissue reject release remove reopen send ship submit turn undo update upload void write",
);
/** How a thing is done, what a word means, what may be uploaded and who may do what. "How many" and "how about" are no such questions. */
const ABOUT_THE_APP =
  /\bhow\b(?!\s+(?:many|much|about)\b)|\bwhat\s+(?:do|does)\b.*\bmean\b|\bwhat\s+happens\b|\b(?:can|could|may|should|must|shall)\s+(?:(?:i|we|you)\s+)?upload\b|\b(?:where|when)\s+(?:do|can|should|must)\s+(?:i|we)\s+(?:check|confirm|review)\b|^\s*who\s+(?:can|could|may|should|must|(?!is\b|was\b|has\b|does\b)\w+s)\b/i;
/** "Can POs be confirmed by Finance?", and not "Can the invoice 88020 be confirmed?" */
const WHAT_MAY_BE =
  /^\W*(?:can|could|may|should|must|shall)\s+(?:[a-z-]+\s+){1,4}be\s/i;
/** "Upload PO 4500123" is a task, and "upload from Quillon" a paper. */
const TO_UPLOAD =
  /^\W*(?:let (?:me|us) |(?:please|pls|kindly) )?upload\s+(?!(?:from|of|for|with|by|in|on|dated|since|before|after|that|which|is|was|has)\b)\S/i;
/** "Where do I upload it?" and "can we change it?", and not "did I send it?" */
const isAskedToDo = (sentence: Sentence, at: number): boolean =>
  /^(?:i|we)$/.test(lowAt(sentence, at - 1)) &&
  /^(?:do|can|could|may|should|must|shall)$/.test(lowAt(sentence, at - 2));
/** "Do I need to check every document?", and not "Which documents do I need to check?" */
const OF_A_DUTY =
  /^\s*(?:(?:do|does)\s+(?:i|we)\s+(?:(?:still|really|always|even)\s+)?have\s+to|(?:must|should|shall)\s+(?:i|we))\b|^\s*(?:do|does)\s+(?:i|we)\b.{0,10}\bneed\b|\b(?:do|does)\s+(?:i|we)\s+(?:(?:still|really|always|even)\s+)?need\b(?!\s+to\s+(?:be\s+)?(?:check|confirm|review))/i;
export const isAboutTheApp = (text: string, sentence: Sentence): boolean =>
  ABOUT_THE_APP.test(text) ||
  TO_UPLOAD.test(text) ||
  WHAT_MAY_BE.test(text) ||
  OF_STOCK.test(text) ||
  sentence.words.some(
    ({ low }, at) =>
      TASKS.has(low) &&
      (lowAt(sentence, at - 1) === "to" || isAskedToDo(sentence, at)),
  );
/** "Do you have any invoices?" asks for some, and "do you read scans?" what Spark can do. */
const FINDS = setOf(
  "have see find show give get send look locate fetch bring pull list display tell open search help know remember",
);
/** With one paper named, they ask for it as well: "Can you check invoice 88020?" */
const READS = setOf("check read summarise summarize explain describe compare");
const IN_PASSING = setOf(
  "also please pls kindly really actually already still ever even currently just quickly maybe perhaps happen to",
);
/** The place of what Spark is asked to do, or whether it can, and -1 where nothing is. */
function verbOfSpark({ words }: Sentence): number {
  const at = words.findIndex(
    ({ low }, place) =>
      /^(?:you|spark)$/.test(low) &&
      /^(?:do|does|can|could|will|would)$/.test(words[place - 1]?.low ?? ""),
  );
  return at === -1
    ? -1
    : words.findIndex(({ low }, place) => place > at && !IN_PASSING.has(low));
}
const WITH_HELP = /\bhelp\s+(?:(?:me|us)\s+)?(?:with|on)\b/i;
/** Whether it asks what Spark does, or what somebody has to do, and not for the paper that is meant. */
export function isAboutTheWork(
  sentence: Sentence,
  text: string,
  isOneMeant: boolean,
): boolean {
  const at = verbOfSpark(sentence);
  const verb = lowAt(sentence, at);
  if (at !== -1 && !FINDS.has(verb) && !isSentToMe(sentence, at)) {
    return !isOneMeant || !READS.has(verb);
  }
  return (OF_A_DUTY.test(text) || WITH_HELP.test(text)) && !isOneMeant;
}

/** How it stands with the order of a PO, which no upload tells. */
const OF_THE_ORDER =
  /\b(?:paid|pay|payments?|status|state|stage|step|stuck|late|due|overdue|delay(?:ed)?|ship(?:ped|ping|ment)?|deliver(?:y|ed)?|packed|held|hold|approved|stock|track(?:ing)?|cancel(?:led)?|(?:news|updates?)\s+(?:on|about|of|for))\b/i;
/** With a paper named, only a question about a state is one: "shipping documents" are papers. */
const HOW_ITS_ORDER_STANDS =
  /^\s*(?:is|are|was|were|has|have|did|when|why|what(?:['\u2019]?s)?)\b.*\b(?:paid|status|state|stage|late|due|overdue|delayed|shipped|delivered|packed|held|approved|cancelled)\b/i;

/** Whether a question is about the order itself: "Which order is PO-BD-4380?", "Has the invoice for it been paid?" */
export const asksOfTheOrder = (
  text: string,
  { words, used }: Sentence,
  kinds: readonly KindAt[],
): boolean =>
  kinds.length > 0
    ? HOW_ITS_ORDER_STANDS.test(text)
    : OF_THE_ORDER.test(text) ||
      words.some(({ low }, at) => !used.has(at) && /^orders?$/.test(low));

/** What stands on a paper or how it is with it, and not which paper it is. */
const WHAT_IT_SAYS =
  /\bwhat(?:['\u2019]?s| is| are| was)\s+(?:written\s+)?(?:in|on|inside)\b|\bwhat\b.*\b(?:say|says|contain|contains)\b|\bread\s+(?:me\s+)?(?:the|my|our|page)\b|\b(?:summar(?:y|i[sz]e)|explain|describe)\b|\btell me (?:about|what)\b|\b(?:tell me|what(?:['\u2019]?s| is| are| was)) the (?:total|amount|price|quantity|currency|terms|date)\b|\bwhat (?:type|kind)\b|\bhow much\b|\b(?:find|found|read|missing)\s+(?:in|on|from)\b/i;
const A_FIELD =
  /\b(?:total|amount|price|quantity|quantities|currency|terms|lines?|items|fields?|pages?|date|customer|vendor|supplier|company|type|kind|state|status|(?:po|pi|order|invoice|document|part) numbers?)\b/i;
/** "The total on it" is one, and "the papers of a company" is none. */
export const asksForAField = (text: string): boolean => {
  const field = text.search(A_FIELD);
  return field !== -1 && /\b(?:on|in|of)\b/i.test(text.slice(field));
};
export const asksWhatItSays = (text: string): boolean =>
  WHAT_IT_SAYS.test(text) || asksForAField(text);

const BESIDE_A_KIND = setOf("customer vendor supplier company type kind");
/** A sentence without what only says whose papers are meant, or which: "customer POs in May" asks for no customer. */
export const withoutWhose = (
  { words }: Sentence,
  kinds: readonly KindAt[],
): string =>
  words
    .filter(
      ({ low }, at) =>
        !BESIDE_A_KIND.has(low) ||
        !kinds.some(({ at: start, next }) => at >= start - 1 && at < next),
    )
    .map(({ typed }) => typed)
    .join(" ");

const POLITE = setOf(
  "please pls kindly just only also actually maybe yes no hi hey hello spark ok okay so and but now then can could may might would will you can't cant cannot couldn't urgent urgently asap first",
);
const ASKS_FOR = setOf(
  "find show search searching look list get got give fetch locate retrieve see view any which what whats where wheres have has is are was were need want pull bring display check tell open read did do does go take send checking trying",
);
/** They ask about one paper, and for none. */
const ASKS_ABOUT = setOf("who when how summarise summarize explain describe");
const WANTS = setOf("need want mean meant like looking find search see");
const SHOWS = setOf("show find get give fetch locate bring list pull send");
const MUST = setOf("should must was were");
/** "Let me see", "let's have a look at", and not "let me know when it comes". */
const LETS = setOf("see have look view check find open read");
/** "I have to check the PO", "we should have the PO" and "I think we have the PO", and not "I think we have to sign it". */
const BELIEVES =
  /^(?:(?:i|we) have to (?:see|check|find|look|review|compare)\b|(?:i (?:think|thought|believe|guess) (?:i|we)|(?:i|we) (?:should|must|might)) have (?!to\b))/;
/** Whose wish it is may come first: "My boss wants the invoices from Quillon". */
const IS_WANTED = setOf("needs wants asks asked asking looking chasing");
const BEFORE_A_KIND = setOf(
  "a an the my our own all any some every each one both either already still this that these those latest last newest most recent uploaded confirmed unconfirmed new customer vendor supplier from two three four five six ten few couple of and or & actual relevant respective particular specific specifically list copy copies",
);

/** The place of the first word that says something: "pls" may be packing lists, and "May" a month. */
const startOf = ({ words, used }: Sentence, from = 0): number =>
  words.findIndex(
    ({ low }, at) => at >= from && (used.has(at) || !POLITE.has(low)),
  );
/** "Summarise the PO from Quillon", and not "explain the packing list". */
export const asksAbout = (sentence: Sentence): boolean =>
  ASKS_ABOUT.has(lowAt(sentence, startOf(sentence)));

/** "Translate the invoice 88020", "Approve Quillon's PO" and "Send it to Quillon": what no rule knows, or can do, is for the guide. */
export function startsUnknown(
  sentence: Sentence,
  names: readonly Place[],
): boolean {
  const at = startOf(sentence);
  const isOpenVerb =
    isOpenAt(sentence, at) &&
    !ASKS_ABOUT.has(lowAt(sentence, at)) &&
    !ASKS_FOR.has(lowAt(sentence, at)) &&
    !lowAt(sentence, at).endsWith("n't") &&
    (/^(?:the|a|an|my|our|your|his|her|their|this|that|these|those|all|me|us)$/.test(
      lowAt(sentence, at + 1),
    ) ||
      names.some((one) => one.at === at + 1));
  return isOpenVerb || isSentAway(sentence, at);
}

/** "Invoices from Halvorn in December": the papers themselves, and no verb. */
function beginsWithThem(
  sentence: Sentence,
  kinds: readonly KindAt[],
  from: number,
): boolean {
  const { used, silent } = sentence;
  const isKind = (at: number): boolean => kinds.some((kind) => kind.at === at);
  const mayLead = (at: number): boolean =>
    used.has(at) || silent.has(at) || BEFORE_A_KIND.has(lowAt(sentence, at));
  const pastLeads = (start: number): number => {
    let at = start;
    while (!isKind(at) && mayLead(at)) at += 1;
    return at;
  };
  const at = pastLeads(from);
  // "The overdue December invoices", and not "they sent invoices".
  const isDescribed = isOpenAt(sentence, at) && !SENDS.has(lowAt(sentence, at));
  return isKind(at) || (isDescribed && isKind(pastLeads(at + 1)));
}

/** Whether what begins at a place asks for papers: "where is", "I need", "do we have". */
function asksFrom(sentence: Sentence, start: number): boolean {
  const { words } = sentence;
  const first = lowAt(sentence, start);
  const next = words.slice(start + 1, start + 4);
  if (first === "let") return next.some(({ low }) => LETS.has(low));
  // "I need", "I'm looking for" and "we'd like to see".
  if (/^(?:i|we)(?:'\p{L}+)?$/u.test(first)) {
    const mayI = /^(?:can|could|may|might)$/.test(lowAt(sentence, start - 1));
    const said = words.slice(start, start + 6).map(({ low }) => low);
    return (
      mayI ||
      next.some(({ low }) => WANTS.has(low)) ||
      BELIEVES.test(said.join(" "))
    );
  }
  if (first === "how") return next[0]?.low === "many";
  // "Help me find the PO", and not "help me upload it"
  if (first === "help") return next.some(({ low }) => SHOWS.has(low));
  // "There should be one"
  if (first === "there" && MUST.has(next[0]?.low ?? "")) return true;
  return (
    ASKS_FOR.has(first) || first.endsWith("n't") || isSentToMe(sentence, start)
  );
}

/** Whether a sentence asks for papers, or only speaks of them: "The customer sent the invoice twice." */
export function asksForThem(
  sentence: Sentence,
  kinds: readonly KindAt[],
): boolean {
  const { words } = sentence;
  const start = startOf(sentence);
  // "I uploaded it last week, show it to me"
  const isOnlyThen = words.some(
    ({ low }, at) => words[at - 1]?.ends === true && SHOWS.has(low),
  );
  // "I uploaded it but can't find it", "there is one that I cannot see"
  const isMissed = words.some(
    ({ low }, at) =>
      /^(?:find|see|locate)$/.test(low) &&
      /^(?:cannot|can't|couldn't)$/.test(lowAt(sentence, at - 1)),
  );
  // "The customer called again, where is the invoice?"
  const isBehindAComma = words
    .slice(0, kinds[0]?.at ?? 0)
    .some(
      (_, at) =>
        words[at - 1]?.ends === true &&
        asksFrom(sentence, startOf(sentence, at)),
    );
  if (isOnlyThen || isMissed || isBehindAComma || asksFrom(sentence, start)) {
    return true;
  }
  // "I asked Priya to find it" and "how do I find it" say nothing else of a wish.
  const first = lowAt(sentence, start);
  if (/^(?:let|how|help|(?:i|we)(?:'\p{L}+)?)$/u.test(first)) return false;
  // "From Quillon I need the packing list"
  const isWish = words
    .slice(0, kinds[0]?.at ?? 0)
    .some(
      ({ low }, at) =>
        IS_WANTED.has(low) ||
        (low === "like" && lowAt(sentence, at - 1) === "would") ||
        (/^(?:need|want)$/.test(low) &&
          /^(?:i|we)$/.test(lowAt(sentence, at - 1))),
    );
  return isWish || beginsWithThem(sentence, kinds, start);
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

const LATEST = setOf("latest last newest recent");
/** "my latest upload", "the last invoice from Halvorn": one paper, and the newest of them. */
export const meansTheNewest = (
  sentence: Sentence,
  kinds: readonly KindAt[],
): boolean => oneAfter(sentence, kinds, LATEST);

const OWN = setOf("my our");
const TO_CHECK = /\bcheck(?:ed|ing|s)?\b/i;
const JUST_UPLOADED = /\b(?:i|we)\s+(?:have\s+|just\s+)*uploaded\b/i;
export const saysJustUploaded = (text: string): boolean =>
  JUST_UPLOADED.test(text);
const OPENS =
  /^\s*(?:(?:please|can you|could you|would you)\s+)*(?:open|go to|take me to)\b/i;
export const asksToOpen = (text: string): boolean => OPENS.test(text);

interface AskedOfOne {
  readonly text: string;
  /** The sentence asks for papers. */
  readonly isRequest: boolean;
  readonly isDated: boolean;
}

/**
 * "What is the total on my last invoice?": what is asked of one paper that is
 * the person's own, the newest or the one of a day, whatever it is. "My upload
 * limit" is none, and "I uploaded the invoice, but ..." asks for something else.
 */
export function asksOfOne(
  sentence: Sentence,
  kinds: readonly KindAt[],
  { text, isRequest, isDated }: AskedOfOne,
): boolean {
  const { words, used } = sentence;
  const saysNoMoreAfter = ({ next }: KindAt): boolean =>
    words[next] === undefined ||
    used.has(next) ||
    isSmall(lowAt(sentence, next));
  return (
    (isRequest || asksAbout(sentence)) &&
    (asksWhatItSays(text) || A_FIELD.test(text) || TO_CHECK.test(text)) &&
    (meansTheNewest(sentence, kinds) ||
      oneAfter(sentence, kinds, OWN) ||
      JUST_UPLOADED.test(text) ||
      (isDated && !kinds.some(({ many }) => many))) &&
    kinds.every(saysNoMoreAfter)
  );
}

/** "How many HX-MK-750B do we have?" asks for the stock. */
const OF_THE_STOCK = setOf("we us our many much");

/** Whether the numbers of a sentence ask for papers without a kind: as a PO number or a file, or with nothing else said. */
export const asksByNumber = (
  { words }: Sentence,
  numbers: readonly NumberAt[],
  saysMore: boolean,
): boolean =>
  numbers.some(({ order, isFile }) => order?.by === "po" || isFile) ||
  // "Find PK-5512" is one, and "What is 2FA?" is none.
  (numbers.some(({ text }) => /(?:\d.*){3}/.test(text)) &&
    !words.some(({ low }) => OF_THE_STOCK.has(low)) &&
    !saysMore);

/** What was understood of a sentence besides its kinds. */
export interface Understood {
  /** The sentence asks for papers, and does not only speak of them. */
  readonly isRequest: boolean;
  readonly isNamed: boolean;
  /** By a state or by printed dates. */
  readonly isNarrowed: boolean;
  /** "The confirmed PO" and "the PO of 18 December" are one, and "the PO is confirmed" is none. */
  readonly isChosen: boolean;
  readonly hasTime: boolean;
  /** It is said what they are for: "for the meeting". */
  readonly hasPurpose: boolean;
  /** Something was said that no search can follow. */
  readonly saysMore: boolean;
}

/**
 * Whether a sentence that gives no number asks for papers. With nothing that
 * narrows them either, they have to be the person's own, the newest or several,
 * and nothing more may be said of them.
 */
export function asksForPapers(
  sentence: Sentence,
  kinds: readonly KindAt[],
  understood: Understood,
): boolean {
  const { words } = sentence;
  const { isNarrowed, hasTime, hasPurpose, saysMore } = understood;
  if (!understood.isRequest) return false;
  if (understood.isNamed) return true;
  // "Which of my uploads has this part number on it?" does not say which number.
  if (words.some(({ low }) => /^(?:numbers?|parts?)$/.test(low))) return false;
  const isOurs = words.some(({ low }) => /^(?:i|we|my|our|mine)$/.test(low));
  const isOwn =
    isOurs || meansTheNewest(sentence, kinds) || kinds.some(({ many }) => many);
  if (!isOwn) {
    // "Which PO is not confirmed yet?"
    const isWhich = kinds.some(({ at }) =>
      /^(?:which|any)$/.test(lowAt(sentence, at - 1)),
    );
    // "Has the PO from December been paid?" asks how it is with one, and "have you got an urgent one?" for it.
    const said = words.slice(0, 3).map(({ low }) => low);
    const asksOfIt =
      /^(?:is|are|was|were|has|have|do|does|did) (?!there\b|any\b|(?:i|we|you) (?:have|got|get|received?|see|find|upload(?:ed)?)\b)/.test(
        said.join(" "),
      );
    return (
      (understood.isChosen || (isWhich && isNarrowed)) &&
      !(saysMore && asksOfIt)
    );
  }
  if (isNarrowed) return true;
  // "The papers for the auditors": what any papers are for does not say which are meant.
  const isAnyFor =
    hasPurpose && !isOurs && kinds.every(({ type }) => type === null);
  // One word, "invoices", is left to the guide.
  const isOneWord = kinds[0]?.at === 0 && !hasTime;
  return !isAnyFor && !isOneWord && !saysMore;
}
