import { z } from "zod";
import { apiPath } from "./auth-routes.js";
import { dataEnvelope } from "./envelope.js";
import { seedPossibleMatchSchema } from "./order-seed.js";

// What the order page shows beside its checks: the customer and each item line
// of an order, the record each one matched on its Business Central number, and
// the look-alikes with another number. A name is never a key (CLAUDE.md data
// rules). Nothing here is a price: this answer is the same for every role.

export const orderMatchRowSchema = z.object({
  kind: z.enum(["customer", "item"]),
  /** The order line an item row belongs to; null for the customer. */
  lineNo: z.int().min(1).nullable(),
  /** The number the order holds. */
  printedNo: z.string().min(1),
  /** The name the order holds (a line's description), when it has one. */
  printedName: z.string().nullable(),
  /** Set only when this number is a Business Central record's own number. */
  matchedNo: z.string().nullable(),
  matchedName: z.string().nullable(),
  /** Other records with a similar name. Never the matched record, never the number as written. */
  possibleMatches: z.array(seedPossibleMatchSchema),
});
export type OrderMatchRow = z.infer<typeof orderMatchRowSchema>;

export const orderMatchesSchema = z.object({
  orderNo: z.string().min(1),
  rows: z.array(orderMatchRowSchema),
});
export type OrderMatches = z.infer<typeof orderMatchesSchema>;

export const orderMatchesResponseSchema = dataEnvelope(orderMatchesSchema);

/** GET: the matches of one order. */
export function orderMatchesPath(orderNo: string): string {
  return apiPath(`/orders/${encodeURIComponent(orderNo)}/matches`);
}
