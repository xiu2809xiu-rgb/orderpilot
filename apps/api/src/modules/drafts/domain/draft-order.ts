import type { CustomerWords } from "./customer-words.js";

/**
 * What a draft may know of an order. This is the whole of it: no unit price,
 * line amount, total, payment term, bank detail, contact or note exists in
 * this type, and `DraftPrompt` copies field by field, so one added to the
 * order later cannot reach a model by being there.
 */
export interface DraftSourceOrder {
  readonly orderNo: string;
  readonly customerNo: string;
  readonly customerName: string | null;
  readonly customerPoReference: string;
  readonly orderDate: string;
  /** Where the order stands and when it ships, in words for the customer. */
  readonly told: CustomerWords;
  readonly lines: readonly {
    readonly itemNo: string;
    readonly description: string;
    readonly quantity: string;
    /** What stock can supply of the line, or null when stock covers it or is not known. */
    readonly availableQuantity: string | null;
  }[];
}
