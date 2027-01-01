import type { CustomerWords } from "./customer-words.js";
import type { ShortItem } from "./revision-request.js";

/**
 * What a draft may know of an order. This is the whole of it, with where the
 * order stands: no unit price, line amount, total, payment term, bank detail,
 * contact or note exists in this type, and `DraftPrompt` copies field by field,
 * so one added to the order later cannot reach a model by being there.
 */
export interface DraftOrder {
  readonly orderNo: string;
  readonly customerNo: string;
  readonly customerName: string | null;
  readonly customerPoReference: string;
  readonly orderDate: string;
  readonly lines: readonly {
    readonly itemNo: string;
    readonly description: string;
    readonly quantity: string;
  }[];
  /** The items the order asks more of than we have. */
  readonly short: readonly ShortItem[];
}

/** An order that a new text is written about. */
export interface DraftSourceOrder extends DraftOrder {
  /** Where the order stands and when it ships, in words for the customer. */
  readonly told: CustomerWords;
}
