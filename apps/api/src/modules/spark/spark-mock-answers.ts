import {
  documentResultSchema,
  documentsResultSchema,
  orderResultSchema,
  ordersResultSchema,
  stockResultSchema,
  type DocumentResult,
  type DocumentsResult,
  type OrderResult,
  type OrdersResult,
  type Price,
  type StockResult,
} from "./tools/spark-tool-results.js";
import type { OfAnItem } from "./spark-mock-questions.js";

// The sentences the offline mock says. Each is built from the result a tool
// gave, read back through the schema the tool wrote it with, and never from a
// figure written down here: a stock count that changes in the data changes
// here with it. The mock is a stand-in for a model, so it states only what a
// tool returned and says plainly when there is nothing to state.

export const SPARK_CANNOT_REPLY =
  "I can look up the stock of an item, find orders, read one order, and say how something is done here. I cannot answer that one, and I do not guess. Try asking about stock, for example: How many HP monitors do we have?";
/** The same, for a person who is also offered the two tools that read their own uploads (ADR 0092). */
export const SPARK_CANNOT_REPLY_WITH_UPLOADS =
  "I can look up the stock of an item, find orders, read one order, read your own uploads, and say how something is done here. I cannot answer that one, and I do not guess. Try asking about stock, for example: How many HP monitors do we have?";
/** What it can do is what it was offered: a role that may not upload is not told of uploads. */
export const cannotReply = (uploads: boolean): string =>
  uploads ? SPARK_CANNOT_REPLY_WITH_UPLOADS : SPARK_CANNOT_REPLY;
export const SPARK_REFUSED_REPLY =
  "I could not look that up for you, so I have no answer to give. I do not guess.";
export const SPARK_UNREADABLE_REPLY =
  "I could not read what the lookup returned, so I have no answer to give. I do not guess.";

/** 1020 as "1,020" and "880.00" as "880": the way a person reads a quantity. */
function plain(value: string): string {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString("en-US", { maximumFractionDigits: 2 })
    : value;
}

/** "5,000 USD" and "7,960.80 USD": an amount has two digits of cents or none. */
function moneyOf(price: Price): string {
  if ("hidden" in price) return "hidden for your role";
  const cents = Number.isInteger(Number(price.value)) ? 0 : 2;
  const amount = Number(price.value).toLocaleString("en-US", {
    minimumFractionDigits: cents,
    maximumFractionDigits: cents,
  });
  return `${amount} ${price.currency}`;
}

/**
 * The text between the fence the tool loop wraps a result in. It does not rely
 * on the nonce: it takes whatever id the opening and closing lines carry. A
 * result the loop cut is not valid JSON, and reads as nothing.
 */
const FENCED =
  /^<untrusted-data id="[A-Za-z0-9]+" label="[^"]*">\n([\s\S]*)\n<\/untrusted-data id="[A-Za-z0-9]+">$/;

export function unfenced(output: string): unknown {
  const body = FENCED.exec(output.trim())?.[1];
  if (body === undefined) return undefined;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

type FoundItem = Extract<StockResult, { found: true }>["items"][number];

/**
 * One item as a few lines of the markdown the web draws (ADR 0091). Its
 * "on hand" stays in one run of text with its figure beside it, so a person
 * and a test read the same words. The item number is written as the tool
 * returned it, so the web can link it to the item.
 */
function itemSentence(item: FoundItem): string {
  return [
    `${item.description} (${item.itemNo}, part ${item.partNumber}):`,
    `- **${plain(item.onHand)}** on hand`,
    `- ${plain(item.onSalesOrders)} on sales orders`,
    `- ${plain(item.onPurchaseOrders)} more are on purchase orders, so **${plain(item.available)}** are available.`,
  ].join("\n");
}

/** Asked what an item costs, its price is the answer, and how many there are is not. */
const priceSentence = ({ description, itemNo, unitPrice }: FoundItem): string =>
  `${description} (${itemNo}): the unit price is **${moneyOf(unitPrice)}**.`;

const SENTENCE_OF: Readonly<Record<OfAnItem, (item: FoundItem) => string>> = {
  stock: itemSentence,
  price: priceSentence,
  both: (item) =>
    `${itemSentence(item)}\n- The unit price is **${moneyOf(item.unitPrice)}**.`,
};

export function stockSentenceOf(
  data: unknown,
  asked: OfAnItem = "stock",
): string {
  const parsed = stockResultSchema.safeParse(data);
  if (!parsed.success) return SPARK_UNREADABLE_REPLY;
  const result: StockResult = parsed.data;
  if (!result.found) return result.message;
  const head =
    result.items.length === 1
      ? "One item matches. "
      : `${String(result.matched)} items match${result.matched > result.items.length ? `; these are the first ${String(result.items.length)}` : ""}. `;
  const sentences = result.items.map(SENTENCE_OF[asked]);
  return `${head.trim()}\n\n${sentences.join("\n\n")}`;
}

function orderRowSentence(
  order: Extract<OrdersResult, { found: true }>["orders"][number],
): string {
  const who = order.customerName ?? order.customerNo;
  const state = order.status ?? order.captureState ?? "no state yet";
  const short =
    order.shortageCount > 0
      ? `, short of stock on ${String(order.shortageCount)} item${order.shortageCount === 1 ? "" : "s"}`
      : "";
  return `**${order.orderNo}** for ${who}, dated ${order.orderDate}, ${state}, amount ${moneyOf(order.amount)}${short}.`;
}

export function ordersSentenceOf(data: unknown): string {
  const parsed = ordersResultSchema.safeParse(data);
  if (!parsed.success) return SPARK_UNREADABLE_REPLY;
  const result: OrdersResult = parsed.data;
  if (!result.found) return result.message;
  const head = `${String(result.matched)} order${result.matched === 1 ? "" : "s"} match${result.matched > result.orders.length ? `; these are the ${String(result.orders.length)} most recent` : ""}. `;
  return `${head.trim()}\n${result.orders.map((order) => `- ${orderRowSentence(order)}`).join("\n")}`;
}

export function orderSentenceOf(data: unknown): string {
  const parsed = orderResultSchema.safeParse(data);
  if (!parsed.success) return SPARK_UNREADABLE_REPLY;
  const result: OrderResult = parsed.data;
  if (!result.found) return result.message;
  const { order } = result;
  const lines = `It has ${String(order.lineCount)} line${order.lineCount === 1 ? "" : "s"}.`;
  return `${orderRowSentence(order)} ${lines}`;
}

/** The upload a listing names first and says it can read, or null when there is none. */
export function firstReadableDocumentId(data: unknown): string | null {
  const parsed = documentsResultSchema.safeParse(data);
  if (!parsed.success || !parsed.data.found) return null;
  return (
    parsed.data.documents.find((document) => document.readable)?.id ?? null
  );
}

export function documentsSentenceOf(data: unknown): string {
  const parsed = documentsResultSchema.safeParse(data);
  if (!parsed.success) return SPARK_UNREADABLE_REPLY;
  const result: DocumentsResult = parsed.data;
  if (!result.found) return result.message;
  const rows = result.documents.map(
    (document) =>
      `- **${document.name}**, ${document.status}${document.readable ? "" : ", not read yet"}.`,
  );
  return `${String(result.documents.length)} upload${result.documents.length === 1 ? "" : "s"}${result.more ? ", the newest" : ""}.\n${rows.join("\n")}`;
}

/**
 * What the mock says of a document it read. It names the file and counts what
 * it was given and says which fields it saw, and it never repeats a value or a
 * word of the page: a stand-in for a model must not be steerable by the text
 * of a file, and a test holds it to that.
 */
export function documentSentenceOf(data: unknown): string {
  const parsed = documentResultSchema.safeParse(data);
  if (!parsed.success) return SPARK_UNREADABLE_REPLY;
  const result: DocumentResult = parsed.data;
  if (!result.found) return result.message;
  if (!result.readable) {
    return result.reason === "not_ready"
      ? "That upload has not been read yet, so I have nothing of it to give."
      : "I may not read that upload, so I have nothing of it to give.";
  }
  const { document } = result;
  const where =
    document.page === null
      ? "It has no such page."
      : `Page ${String(document.page)} of ${String(document.pageCount)} has ${String(document.pageText.length)} characters of text.`;
  const uncertain = document.fields.filter((field) => field.uncertain);
  const count = document.fields.length;
  const found = `I see ${String(count)} field${count === 1 ? "" : "s"}`;
  // The names of the fields to check, never their values: a value is the page's own text.
  const toCheck =
    uncertain.length === 0
      ? ""
      : `, and ${String(uncertain.length)} ${uncertain.length === 1 ? "needs" : "need"} checking: ${uncertain
          .slice(0, 6)
          .map((field) => fieldWordsOf(field.id))
          .join(", ")}`;
  return `**${document.name}** ${statusWordsOf(document.status)}. ${where}\n${found}${toCheck}.`;
}

/** The review page's names for the fields of a PO, in words a person reads. */
const FIELD_WORDS: Readonly<Record<string, string>> = {
  customerName: "customer name",
  customerNumber: "customer number",
  poNumber: "PO number",
  poDate: "PO date",
  requiredDate: "required date",
  currency: "currency",
  incoterms: "Incoterms",
  paymentTerms: "payment terms",
  billTo: "bill to",
  shipTo: "ship to",
  buyerContact: "buyer contact",
  "lines.partNumber": "part number",
  "lines.description": "description",
  "lines.quantity": "quantity",
  "lines.unitPrice": "unit price",
  "lines.amount": "line amount",
  subtotal: "subtotal",
  tax: "tax",
  freight: "freight",
  total: "total",
};

/** "poNumber" is "PO number"; "lines.unitPrice[0]" is "unit price of line 1". */
export function fieldWordsOf(id: string): string {
  const match = /^(.+)\[(\d+)\]$/.exec(id);
  const key = match?.[1] ?? id;
  const words = FIELD_WORDS[key] ?? key;
  return match?.[2] === undefined
    ? words
    : `${words} of line ${String(Number(match[2]) + 1)}`;
}

/** What a document's status means, said of the document. */
const STATUS_WORDS: Readonly<Record<string, string>> = {
  UPLOADED: "is stored and waiting to be read",
  READING: "is being read",
  READ: "has been read",
  CLASSIFYING: "is being sorted",
  EXTRACTING: "is having its fields read",
  NEEDS_REVIEW: "has its fields read, waiting for a person to check them",
  CONFIRMED: "has been confirmed by a person",
  FAILED: "could not be read to the end",
  REFUSED: "was refused",
  BLOCKED_BY_POLICY: "was held back by a data rule",
  UNSUPPORTED: "is of a kind I cannot read",
  DELETED: "has been deleted",
};

export function statusWordsOf(status: string): string {
  return (
    STATUS_WORDS[status] ?? `is ${status.toLowerCase().replaceAll("_", " ")}`
  );
}
