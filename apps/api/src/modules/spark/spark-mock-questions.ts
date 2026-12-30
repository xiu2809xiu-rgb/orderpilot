import { helpTermsIn } from "@orderpilot/shared";
import type { MockToolCallScript } from "../ai/providers/mock-scripts.js";
import { CHECK_STOCK } from "./tools/check-stock.tool.js";
import { FIND_DOCUMENTS } from "./tools/find-documents.tool.js";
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

/** An order to do something: "Cancel SO-0006", "please send the PI". */
const ASKS_TO_ACT =
  /^\s*(?:(?:please|pls|just|now|then|and|so|hi|hey|hello|ok|okay|spark|can you|could you|would you|will you)[\s,]+)*(?:add|approve|arrange|assign|book|buy|cancel|change|clear|confirm|correct|create|delete|disable|download|draft|edit|email|enable|enter|erase|export|fix|issue|mail|make|mark|move|pack|pay|place|post|print|purchase|raise|reissue|reject|release|remove|reopen|reply|reset|reverse|send|set|ship|submit|switch|turn|undo|update|upload|void|write)\b/i;

const ORDER_NO = /\bSO-[0-9-]{3,20}\b/i;
const ITEM_NO = /\bI-\d{4}\b/i;
const CUSTOMER_NO = /\bC-\d{4}\b/i;
const UPLOAD_ID =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

/** What is in the person's own uploads, and not how uploading works. */
const OWN_UPLOADS =
  /\b(?:my|our|latest|last|newest|recent)\s+(?:\w+\s+){0,2}(?:uploads?|documents?|files?)\b|\b(?:which|what|list|show(?: me)?)\s+(?:the\s+)?(?:uploads?|documents?)\b|\b(?:i|we)\s+(?:have\s+|just\s+)*uploaded\b/i;
/** Something is the matter with an upload, so what to do about it is the question. */
const TROUBLE =
  /\b(?:wrong|mistake|delete|remove|undo|replace|refused|rejected|stuck|fail(?:s|ed|ing)?|errors?|too (?:big|large|long)|not (?:accepted|allowed|read|working))\b/i;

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

/** The tool a question asks for, or null when Spark has none for it. */
export function callFor(
  question: string,
  offered: ReadonlySet<string>,
): MockToolCallScript | null {
  const help = helpCallFor(question, offered);
  if (help !== null && isAboutTheApp(question)) return help;
  return lookupFor(question, offered) ?? help;
}

/**
 * "How do I cancel SO-0006?" names an order and does not ask to read it, and
 * "What does short on stock mean?" does not ask which orders are.
 */
const isAboutTheApp = (question: string): boolean =>
  ASKS_HOW.test(question) ||
  asksToAct(question) ||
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
  // A tool the person was not offered is never asked for: it would only be refused.
  if (!offered.has(FIND_DOCUMENTS)) return null;
  const document = UPLOAD_ID.exec(question)?.[0];
  if (document !== undefined) {
    const page = /\bpage\s+(\d{1,4})\b/i.exec(question)?.[1];
    return {
      name: GET_DOCUMENT,
      input: {
        documentId: document.toLowerCase(),
        ...(page === undefined ? {} : { page: Number(page) }),
      },
    };
  }
  if (OWN_UPLOADS.test(question) && !TROUBLE.test(question)) {
    return { name: FIND_DOCUMENTS, input: {} };
  }
  return null;
}
