import { helpTermsIn } from "@orderpilot/shared";
import type { MockToolCallScript } from "../ai/providers/mock-scripts.js";
import { canLookFor } from "./spark-mock-order-papers.js";
import { papersAskedOf, type PapersAsked } from "./spark-mock-papers.js";
import { CHECK_STOCK } from "./tools/check-stock.tool.js";
import { FIND_ORDERS } from "./tools/find-orders.tool.js";
import { GET_DOCUMENT } from "./tools/get-document.tool.js";
import { GET_ORDER } from "./tools/get-order.tool.js";
import { SEARCH_HELP } from "./tools/search-help.tool.js";

// Which tool the offline mock asks for. A model reads the question; the mock
// has these few rules, in this order, and the help guide for everything else.

/**
 * Somebody asks how a thing is done, or why they cannot do it. "Can I see the
 * stock of I-0007?" is left out: it asks for the stock, and only politely.
 */
const ASKS_HOW =
  /\bhow\s+to\b|\b(?:how|where|when|why)\s+(?:do|can|could|should|would|must)(?:\s*not|n?['\u2019]?t)?\s+(?:i|we|you|one|people|somebody|someone)\b|\b(?:can|could|may|should|must)(?:\s*not|n?['\u2019]?t)?\s+(?:i|we)\s+(?!see\b|get\b|have\b|know\b|ask\b)/i;

/** "Where can I find the PO from Quillon?" asks for that one. With none named, it asks for the way. */
const ASKS_WHERE_IT_IS =
  /^\s*where\s+(?:can|could|do)\s+(?:i|we)\s+(?:find|get|see)\b/i;

/** An order to do something: "Cancel SO-0006", "please send the PI". */
const ASKS_TO_ACT =
  /^\s*(?:(?:please|pls|just|now|then|and|so|hi|hey|hello|ok|okay|spark|can you|could you|would you|will you)[\s,]+)*(?:add|approve|arrange|assign|book|buy|cancel|change|clear|confirm|correct|create|delete|disable|download|draft|edit|email|enable|enter|erase|export|fix|issue|mail|make|mark|move|pack|pay|place|post|print|purchase|raise|reissue|reject|release|remove|reopen|reply|reset|reverse|send|set|ship|submit|switch|turn|undo|update|upload|void|write)\b/i;

const ORDER_NO = /\bSO-[0-9-]{3,20}\b/i;
const ITEM_NO = /\bI-\d{4}\b/i;
const CUSTOMER_NO = /\bC-\d{4}\b/i;
const UPLOAD_ID =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

/** "Send me the packing list" asks to see it, and tells nobody to send anything. */
const SENDS_TO_ME =
  /^\s*(?:(?:please|pls|can you|could you)\s+)*(?:send|e?-?mail|forward|print)\s+(?:me|us)\b/i;

/**
 * What begins like an order and is none: "SO-0051, ship date?" asks for a date,
 * and "SO-0051, update?" for news.
 */
const ASKS_FOR_IT =
  /^\s*(?:\w+\s*\?|(?:issue|print|release|ship)\s+(?:dates?|days?)\b|purchase\s+(?:orders?|prices?|costs?)\b|pack\s+(?:sizes?|lists?)\b|e?-?mail\s+address)/i;

const isOrder = (part: string): boolean =>
  ASKS_TO_ACT.test(part) && !ASKS_FOR_IT.test(part);

/** The sentence that orders something, wherever in the question it stands: "The PO is wrong. Cancel it." */
function orderIn(question: string): string | null {
  const sentences = question.split(/(?<=[.!?])\s+|\n+/);
  return (
    sentences.find((sentence) => sentence.split(/[,;:]/).some(isOrder)) ?? null
  );
}

export const asksToAct = (question: string): boolean =>
  orderIn(question) !== null;

/** What somebody wants to know of an item: how many there are, what it costs, or both. */
export type OfAnItem = "stock" | "price" | "both";

export function askedOfAnItem(question: string): OfAnItem {
  if (!/\b(?:costs?|prices?|priced)\b/i.test(question)) return "stock";
  return /\b(?:stock|how many|on hand|available|availability|left|quantity)\b/i.test(
    question,
  )
    ? "both"
    : "price";
}

/** The guide takes a few words, and a person may have pasted a page of them. */
const HELP_QUESTION_CUT = 300;

/**
 * A look into the help guide, or null when this run has no such tool. Told to do
 * something, it looks up that sentence: what is said around it is not the task.
 */
function helpCallFor(
  question: string,
  offered: ReadonlySet<string>,
): MockToolCallScript | null {
  const task = orderIn(question) ?? question;
  const asked = task.trim().slice(0, HELP_QUESTION_CUT).trim();
  if (asked === "" || !offered.has(SEARCH_HELP)) return null;
  return { name: SEARCH_HELP, input: { question: asked } };
}

/**
 * The papers a question asks for, unless it is a question for another rule.
 * `today` is the day in the instructions.
 */
export function papersFor(
  question: string,
  offered: ReadonlySet<string>,
  today: string | null,
): PapersAsked | null {
  const papers = papersAskedOf(question, today);
  if (papers === null || !canLookFor(papers, offered)) return null;
  if (SENDS_TO_ME.test(question)) return papers;
  const { order, filters } = papers;
  const wantsToSeeOne =
    ASKS_WHERE_IT_IS.test(question) &&
    (order !== undefined || filters.search !== undefined) &&
    !asksToAct(question);
  // "What is PO-BD-4380?" asks for that one, and not what a PO is.
  const isForTheGuide =
    (asksForATask(question) && !wantsToSeeOne) ||
    (order === undefined && asksForAMeaning(question));
  if (offered.has(SEARCH_HELP) && isForTheGuide) return null;
  // "The invoice of SO-0051" asks for a paper of it, and not for the order.
  const ofAnOrder = order !== undefined && !ITEM_NO.test(question);
  return ofAnOrder || lookupFor(question, offered) === null ? papers : null;
}

/** The tool any other question asks for, or null when Spark has none for it. */
export function callFor(
  question: string,
  offered: ReadonlySet<string>,
): MockToolCallScript | null {
  const help = helpCallFor(question, offered);
  const isForTheGuide = asksForATask(question) || asksForAMeaning(question);
  if (help !== null && isForTheGuide) return help;
  return lookupFor(question, offered) ?? help;
}

/** "How do I cancel SO-0006?" names an order and does not ask to read it. */
const asksForATask = (question: string): boolean =>
  ASKS_HOW.test(question) || asksToAct(question);

/** "What does short on stock mean?" does not ask which orders are. */
const asksForAMeaning = (question: string): boolean =>
  helpTermsIn(question).length > 0;

function lookupFor(
  question: string,
  offered: ReadonlySet<string>,
): MockToolCallScript | null {
  // As a model would: the two words that were typed, and not the item's own name.
  const named = /\b(hp)\b[^.?!]*\b(monitors?)\b/i.exec(question);
  if (named !== null) {
    return { name: CHECK_STOCK, input: { search: named.slice(1).join(" ") } };
  }
  const order = ORDER_NO.exec(question)?.[0];
  if (order !== undefined) {
    return { name: GET_ORDER, input: { orderNo: order.toUpperCase() } };
  }
  const item = ITEM_NO.exec(question)?.[0];
  if (item !== undefined) {
    return { name: CHECK_STOCK, input: { search: item.toUpperCase() } };
  }
  const customer = CUSTOMER_NO.exec(question)?.[0];
  if (customer !== undefined && /\borders?\b/i.test(question)) {
    return {
      name: FIND_ORDERS,
      input: { customerNo: customer.toUpperCase() },
    };
  }
  if (/\b(short|waiting)\b[^.?!]*\bstock\b/i.test(question)) {
    return { name: FIND_ORDERS, input: { waitingForStock: true } };
  }
  if (/\b(latest|recent|newest)\s+orders\b/i.test(question)) {
    return { name: FIND_ORDERS, input: {} };
  }
  const document = UPLOAD_ID.exec(question)?.[0];
  if (document === undefined || !offered.has(GET_DOCUMENT)) return null;
  const page = /\bpage\s+(\d{1,4})\b/i.exec(question)?.[1];
  return {
    name: GET_DOCUMENT,
    input: {
      documentId: document.toLowerCase(),
      ...(page === undefined ? {} : { page: Number(page) }),
    },
  };
}
