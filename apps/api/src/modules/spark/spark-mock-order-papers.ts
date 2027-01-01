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
import { callAfterFound, foundSentenceOf } from "./spark-mock-found.js";
import { openSentenceOf } from "./spark-mock-open.js";
import type { PapersAsked } from "./spark-mock-papers.js";
import { FIND_DOCUMENTS } from "./tools/find-documents.tool.js";
import { FIND_ORDERS } from "./tools/find-orders.tool.js";
import { GET_DOCUMENT } from "./tools/get-document.tool.js";
import { OFFER_TO_OPEN } from "./tools/offer-to-open.tool.js";
import { foundResultSchema } from "./tools/spark-found-results.js";
import { openResultSchema } from "./tools/spark-open-results.js";
import { ordersResultSchema } from "./tools/spark-tool-results.js";

// What the offline mock does for a question on papers, one look after the other
// (ADR 0133). A person's own uploads come first. The papers of an order are not
// among them: they stand on the Documents tab of its page. So where a question
// names an order and no upload matches, the mock offers to open that tab.

/** For a role that uploads nothing, asked for a paper of no order. */
export const SPARK_NO_UPLOADS =
  "Your role does not upload documents, so I have none of yours to look through. Give me an order number or a PO number, and I can offer to open the papers of that order.";
const NO_SUCH_PO = "No order has that PO number";

/** Whether there is anything to look at, or to say, for a person with these tools. */
export const canLookFor = (
  { order }: PapersAsked,
  offered: ReadonlySet<string>,
): boolean =>
  offered.has(FIND_DOCUMENTS) ||
  offered.has(order?.by === "order" ? OFFER_TO_OPEN : FIND_ORDERS);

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

/** How far the looks for the papers of one question have come, by the results so far. */
export class PaperLooks {
  private readonly uploads: unknown;
  private readonly orders: unknown;
  private readonly offer: unknown;
  private readonly fit: Fit;
  /** An upload holds what was asked for, and does not only come close. */
  private readonly matches: boolean;

  constructor(
    private readonly results: MockScriptContext["toolResults"],
    private readonly papers: PapersAsked,
    private readonly offered: ReadonlySet<string>,
  ) {
    this.uploads = this.resultOf(FIND_DOCUMENTS);
    this.orders = this.resultOf(FIND_ORDERS);
    this.offer = this.resultOf(OFFER_TO_OPEN);
    this.fit = this.asked(FIND_ORDERS) ? fitOf(this.orders) : { kind: "none" };
    const found = foundResultSchema.safeParse(this.uploads).data;
    this.matches = found?.found === true && !found.close;
  }

  /** The next look, or null when there is nothing left to look at. */
  next(): MockToolCallScript | null {
    const { filters, order, orderFirst = false } = this.papers;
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
        ? callAfterFound(this.uploads, this.papers)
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

  /** What is said once there is nothing left to look at. */
  sentence(): string {
    const { order, orderFirst = false } = this.papers;
    if (this.fit.kind === "unreadable") return SPARK_UNREADABLE_REPLY;
    if (orderFirst && this.fit.kind !== "none") {
      return ordersSentenceOf(this.orders);
    }
    if (this.matches) {
      const said = this.ofTheUpload();
      return orderFirst ? `${NO_SUCH_PO}. ${said}` : said;
    }
    if (order === undefined) {
      return this.asked(FIND_DOCUMENTS)
        ? foundSentenceOf(this.uploads, this.papers)
        : SPARK_NO_UPLOADS;
    }
    return order.by === "po"
      ? this.ofThePo(order.no)
      : this.ofTheOrder(order.no);
  }

  private asked(tool: string): boolean {
    return this.results.some(({ name }) => name === tool);
  }

  private canAsk(tool: string): boolean {
    return this.offered.has(tool) && !this.asked(tool);
  }

  private resultOf(tool: string): unknown {
    const result = this.results.findLast(({ name }) => name === tool);
    return result === undefined ? undefined : unfenced(result.output);
  }

  /** The list is the answer, or the one upload that was read or offered after it. */
  private ofTheUpload(): string {
    switch (this.results.at(-1)?.name) {
      case GET_DOCUMENT:
        return documentSentenceOf(this.resultOf(GET_DOCUMENT));
      case OFFER_TO_OPEN:
        return openSentenceOf(this.offer);
      default:
        return foundSentenceOf(this.uploads, this.papers);
    }
  }

  private ofThePo(no: string): string {
    const { fit } = this;
    if (fit.kind === "one") {
      const how = fit.exact ? "that PO number" : `${no} in its PO number`;
      // Asked what stands on it, the order's own figures are part of the answer.
      const facts =
        this.papers.then === "read-only-one"
          ? `${ordersSentenceOf(this.orders)}\n\n`
          : "";
      return this.andUploads(
        `${facts}Order ${fit.orderNo} has ${how}, and its papers are on its Documents tab.`,
      );
    }
    if (fit.kind === "several") {
      const how = fit.exact ? "that PO number" : `${no} in their PO number`;
      return this.andUploads(
        `Several orders have ${how}. Tell me which one by its order number.`,
      );
    }
    return this.afterUploads(NO_SUCH_PO);
  }

  private ofTheOrder(no: string): string {
    const { data: offer } = openResultSchema.safeParse(this.offer);
    if (offer?.offered === true) {
      return this.andUploads(
        `The papers of order ${no} are on its Documents tab.`,
      );
    }
    return offer?.reason === "not_found"
      ? this.afterUploads("There is no order with that number")
      : openSentenceOf(this.offer);
  }

  /** With the order found, the uploads are worth a few words, and none when there are none. */
  private andUploads(ofTheOrder: string): string {
    const { data: result } = foundResultSchema.safeParse(this.uploads);
    const looked =
      result !== undefined &&
      (result.found || (!("refused" in result) && result.lookedThrough > 0));
    if (!looked) return ofTheOrder;
    return `${ofTheOrder} None of your uploads matches${result.found ? " exactly" : ""}.`;
  }

  /** With no such order, what the uploads came to is the answer. */
  private afterUploads(noOrder: string): string {
    return this.asked(FIND_DOCUMENTS)
      ? `${foundSentenceOf(this.uploads, this.papers)} ${noOrder} either.`
      : `${noOrder}.`;
  }
}
