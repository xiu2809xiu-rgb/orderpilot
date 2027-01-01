import { z } from "zod";

/**
 * The kinds of task a step can give a role. A starter list for the sales flow:
 * Azri's state machine decides which step creates which task, and adds kinds
 * here. The database holds the kind as plain text, so a new kind needs no
 * migration.
 */
export const TASK_KINDS = [
  "REVIEW_FIELDS",
  /** The product manager says whether the stock covers a submitted order (#251, point 4). */
  "CHECK_STOCK",
  /** Support asks the customer to revise a short order's PO to what is available. */
  "REQUEST_PO_REVISION",
  "RAISE_SPR",
  /** The coordinator sends an SPR raised from stock to the approvers (#251, point 1). */
  "ROUTE_SPR",
  "APPROVE_SPR",
  /** The coordinator hands an approved one back, for its vendor PO. */
  "HAND_BACK_SPR",
  /** After approval: the product manager places the vendor PO, as Spectra said on 5 Nov. */
  "PLACE_VENDOR_PO",
  "SEND_PI",
  "CONFIRM_PAYMENT",
  "PACK_ORDER",
  "RECOUNT_CARTONS",
  "ADD_SHIPPING_DOCUMENTS",
] as const;
export const taskKindSchema = z.enum(TASK_KINDS);
export type TaskKind = z.infer<typeof taskKindSchema>;
