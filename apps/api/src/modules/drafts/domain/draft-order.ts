import type { Role } from "@orderpilot/shared";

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
  readonly shipmentDate: string | null;
  /** Area 2's label in words, or null. */
  readonly status: string | null;
  /** The role that holds the order's current task. */
  readonly heldBy: Role | null;
  readonly lines: readonly {
    readonly itemNo: string;
    readonly description: string;
    readonly quantity: string;
    /** What stock can supply of the line, or null when stock covers it or is not known. */
    readonly availableQuantity: string | null;
  }[];
}
