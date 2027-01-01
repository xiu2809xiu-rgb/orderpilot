import type {
  MockScriptContext,
  MockToolCallScript,
} from "../ai/providers/mock-scripts.js";
import {
  documentSentenceOf,
  ordersSentenceOf,
  SPARK_UNREADABLE_REPLY,
  unfenced,
} from "./spark-mock-answers.js";
import {
  callAfterFound,
  foundSentencesOf,
  wordsFor,
} from "./spark-mock-found.js";
import { openSentenceOf } from "./spark-mock-open.js";
import type { PapersAsked } from "./mock-question/papers.js";
import { FIND_DOCUMENTS } from "./tools/find-documents.tool.js";
import { FIND_ORDERS } from "./tools/find-orders.tool.js";
import { GET_DOCUMENT } from "./tools/get-document.tool.js";
import { OFFER_TO_OPEN } from "./tools/offer-to-open.tool.js";
import { foundResultSchema } from "./tools/spark-found-results.js";
import { openResultSchema } from "./tools/spark-open-results.js";
import { ordersResultSchema } from "./tools/spark-tool-results.js";

// What the offline mock does for one search, one look after the other (ADR
// 0133). A person's own uploads come first. The papers of an order are not among
// them: they stand on the Documents tab of its page. So where a question names
// an order and no upload matches, the mock offers to open that tab.

/** For a role that uploads nothing, asked for a paper of no order. */
export const SPARK_NO_UPLOADS =
  "Your role does not upload documents, so I have none of yours to look through. Give me an order number or a PO number, and I can offer to open the papers of that order.";

/** Whether these tools can look for it. A role that uploads nothing has only the papers of an order. */
export const canLookFor = (
  { order }: PapersAsked,
  offered: ReadonlySet<string>,
): boolean =>
  offered.has(FIND_DOCUMENTS) ||
  (order !== undefined &&
    offered.has(order.by === "order" ? OFFER_TO_OPEN : FIND_ORDERS));

/** What a search for a PO number came to: the order that has it, several, or none. */
type Fit =
  | { readonly kind: "one"; readonly orderNo: string; readonly exact: boolean }
  | { readonly kind: "several"; readonly exact: boolean }
  | { readonly kind: "none" }
  | { readonly kind: "unreadable" };

function fitOf(orders: unknown): Fit {
  const parsed = ordersResultSchema.safeParse(orders);
  if (!parsed.success) return { kind: "unreadable" };
  if (!parsed.data.found) return { kind: "none" };
  const { orders: listed, matched } = parsed.data;
  const own = listed.filter(({ poNumberMatch }) => poNumberMatch === "exact");
  const exact = own.length > 0;
  const [first, second] = exact
    ? own
    : listed.filter(({ poNumberMatch }) => poNumberMatch === "part");
  if (first === undefined) return { kind: "none" };
  // One that is not listed may hold these digits as well.
  return second === undefined && (exact || matched === listed.length)
    ? { kind: "one", orderNo: first.orderNo, exact }
    : { kind: "several", exact };
}

/** A number without its marks and its "PO": "PO-BD-4380" and "bd 4380" are the same. */
const bare = (number: string): string =>
  number
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]/gu, "")
    .replace(/^PO/, "");

type Results = MockScriptContext["toolResults"];

/** What a search is asked among: with others beside it, each names its own number. */
export interface LooksWith {
  readonly offered: ReadonlySet<string>;
  readonly isOnly: boolean;
}

/** How far the looks for one search have come, by the results so far. */
export class PaperLooks {
  private readonly uploads: unknown;
  private readonly orders: unknown;
  private readonly offer: unknown;
  private readonly fit: Fit;
  /** An upload holds what was asked for, and does not only come close. */
  private readonly matches: boolean;
  /** There were uploads to look through. */
  private readonly looked: boolean;
  private readonly refused: boolean;

  constructor(
    private readonly asked: PapersAsked,
    private readonly context: LooksWith,
    private readonly results: Results = [],
  ) {
    this.uploads = this.resultOf(FIND_DOCUMENTS);
    this.orders = this.resultOf(FIND_ORDERS);
    this.offer = this.resultOf(OFFER_TO_OPEN);
    this.fit = this.has(FIND_ORDERS) ? fitOf(this.orders) : { kind: "none" };
    const found = foundResultSchema.safeParse(this.uploads).data;
    this.matches = found?.found === true && !found.close;
    this.refused = found?.found === false && "refused" in found;
    this.looked =
      found?.found === true ||
      (found !== undefined &&
        "lookedThrough" in found &&
        found.lookedThrough > 0);
  }

  /** The same looks once the last one that was asked for has its result. */
  after(result: Results[number]): PaperLooks {
    return new PaperLooks(this.asked, this.context, [...this.results, result]);
  }

  /** The next look, or null when there is nothing left to look at. */
  next(): MockToolCallScript | null {
    const { filters, order, orderFirst = false } = this.asked;
    const toOrders =
      order?.by === "po" && this.canAsk(FIND_ORDERS)
        ? { name: FIND_ORDERS, input: { search: order.no } }
        : null;
    if (orderFirst && toOrders !== null) return toOrders;
    if (orderFirst && this.fit.kind !== "none") return null;
    if (this.canAsk(FIND_DOCUMENTS)) {
      return { name: FIND_DOCUMENTS, input: { ...filters } };
    }
    if (this.matches) {
      return this.results.at(-1)?.name === FIND_DOCUMENTS
        ? callAfterFound(this.uploads, this.asked)
        : null;
    }
    if (toOrders !== null) return toOrders;
    const orderNo =
      order?.by === "order"
        ? order.no
        : this.fit.kind === "one"
          ? this.fit.orderNo
          : null;
    return orderNo !== null && this.canAsk(OFFER_TO_OPEN)
      ? {
          name: OFFER_TO_OPEN,
          input: { place: "order", id: orderNo, tab: "documents" },
        }
      : null;
  }

  /** Whether the answer is on papers, so that what was left out of the search belongs to it. */
  get isOnPapers(): boolean {
    const isOfTheOrder =
      this.asked.orderFirst === true && this.fit.kind !== "none";
    return !isOfTheOrder && (this.looked || this.fit.kind !== "none");
  }

  /** What is said once there is nothing left to look at, each sentence by itself. */
  sentences(): readonly string[] {
    const { order, orderFirst = false } = this.asked;
    if (this.fit.kind === "unreadable") return [SPARK_UNREADABLE_REPLY];
    if (orderFirst && this.fit.kind !== "none") {
      return [ordersSentenceOf(this.orders)];
    }
    if (this.matches) {
      const said = this.ofTheUpload();
      return orderFirst ? [`${this.noSuchPo}.`, ...said] : said;
    }
    if (order === undefined) {
      return this.has(FIND_DOCUMENTS)
        ? foundSentencesOf(this.uploads, this.asked)
        : [SPARK_NO_UPLOADS];
    }
    return order.by === "po"
      ? this.ofThePo(order.no)
      : this.ofTheOrder(order.no);
  }

  private has(tool: string): boolean {
    return this.results.some(({ name }) => name === tool);
  }

  private canAsk(tool: string): boolean {
    return this.context.offered.has(tool) && !this.has(tool);
  }

  private resultOf(tool: string): unknown {
    const result = this.results.findLast(({ name }) => name === tool);
    return result === undefined ? undefined : unfenced(result.output);
  }

  /** One of several numbers is named as it was typed. */
  private get thatPo(): string {
    if (this.context.isOnly) return "that PO number";
    const { filters, order } = this.asked;
    const { search = "" } = filters;
    const no = order?.no ?? "";
    return bare(search) === bare(no) ? search : `the PO number ${no}`;
  }

  private get noSuchPo(): string {
    return `No order has ${this.thatPo}`;
  }

  /** The list is the answer, or the one upload that was read or offered after it. */
  private ofTheUpload(): readonly string[] {
    switch (this.results.at(-1)?.name) {
      case GET_DOCUMENT:
        return [documentSentenceOf(this.resultOf(GET_DOCUMENT))];
      case OFFER_TO_OPEN:
        return [openSentenceOf(this.offer)];
      default:
        return foundSentencesOf(this.uploads, this.asked);
    }
  }

  private ofThePo(no: string): readonly string[] {
    const { fit } = this;
    if (fit.kind === "one") {
      const how = fit.exact ? this.thatPo : `${no} in its PO number`;
      // Asked what stands on it, the order's own figures are part of the answer.
      const facts =
        this.asked.then === "read-only-one"
          ? [ordersSentenceOf(this.orders)]
          : [];
      return [
        ...facts,
        `Order ${fit.orderNo} has ${how}, and any papers it has are on its Documents tab.`,
        ...this.noUpload(),
      ];
    }
    if (fit.kind === "several") {
      const how = fit.exact ? this.thatPo : `${no} in their PO number`;
      return [
        `Several orders have ${how}.`,
        "Tell me which one by its order number.",
        ...this.noUpload(),
      ];
    }
    return this.afterUploads(this.noSuchPo);
  }

  private ofTheOrder(no: string): readonly string[] {
    const { data: offer } = openResultSchema.safeParse(this.offer);
    if (offer?.offered === true) {
      return [
        `Any papers of order ${no} are on its Documents tab.`,
        ...this.noUpload(),
      ];
    }
    return offer?.reason === "not_found"
      ? this.afterUploads("There is no order with that number")
      : [openSentenceOf(this.offer)];
  }

  /** With the order found, the uploads are worth a few words, and none when there are none. */
  private noUpload(): readonly string[] {
    return this.looked
      ? [`I found no ${wordsFor(this.asked)} among your uploads.`]
      : [];
  }

  /**
   * With no such order, what the uploads came to is the answer. "Either" says
   * that the number is on none of them, which only a search for it alone can tell.
   */
  private afterUploads(noOrder: string): readonly string[] {
    if (!this.has(FIND_DOCUMENTS)) return [`${noOrder}.`];
    const { filters, order } = this.asked;
    const { search = "" } = filters;
    const isAlone =
      !this.refused &&
      order !== undefined &&
      Object.keys(filters).length === 1 &&
      bare(search) === bare(order.no);
    return [
      ...foundSentencesOf(this.uploads, this.asked),
      isAlone ? `${noOrder} either.` : `${noOrder}.`,
    ];
  }
}
