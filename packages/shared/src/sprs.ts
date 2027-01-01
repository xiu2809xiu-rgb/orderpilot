// The contract of the SPR list (ADR 0135): every stock purchase requisition,
// where it stands, who holds it and since when. The page of one SPR and what
// is decided there have their contract in area 2's `workflows/spr.ts`, and a
// draft has its own in `spr-drafts.ts`.

import { z } from "zod";
import { mixedPageEnvelope, pageQuerySchema } from "./envelope.js";
import { maskedFieldSchema } from "./governance/masking.js";
import { decimalStringSchema } from "./money.js";
import { orderSourceSchema } from "./order-source.js";
import { roleSchema } from "./roles.js";

/**
 * Where an SPR stands, in the order it goes its way. A draft is one that a
 * person is still writing, and a void one was given up before anybody was
 * asked. A rejected one is not at its end: it is back with whoever corrects it
 * and raises it again. An ordered one has its vendor PO placed.
 */
export const SPR_STATES = [
  "draft",
  "suggested",
  "with-approvers",
  "rejected",
  "approved",
  "ordered",
  "void",
] as const;
export const sprStateSchema = z.enum(SPR_STATES);
export type SprState = z.infer<typeof sprStateSchema>;

export const SPR_SORT_COLUMNS = [
  "recordNo",
  "item",
  "state",
  "quantity",
  "amount",
  "needBy",
  "vendor",
  "requestedAt",
] as const;
export type SprSortColumn = (typeof SPR_SORT_COLUMNS)[number];

const filterText = z.string().trim().min(1).max(60).optional();

/**
 * One page of the list. Without a `sort`, the SPRs that somebody holds come
 * first, the one that has waited longest on top.
 */
export const sprQuerySchema = pageQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  state: sprStateSchema.optional(),
  brand: filterText,
  vendorNo: filterText,
  /** Keeps the stored SPRs, or the samples. Leave out for both. */
  source: orderSourceSchema.optional(),
  sort: z.enum(SPR_SORT_COLUMNS).optional(),
  direction: z.enum(["asc", "desc"]).optional(),
});
export type SprQuery = z.infer<typeof sprQuerySchema>;

export const sprRowSchema = z.object({
  recordNo: z.string().min(1),
  source: orderSourceSchema,
  state: sprStateSchema,
  /** The team whose move it waits for, and since when. Null once it waits for none. */
  held: z.object({ by: roleSchema, since: z.iso.datetime() }).nullable(),
  /** Master data's words for the item's number. Null when it holds no such item: matching stays on the number. */
  item: z.object({
    no: z.string().min(1),
    description: z.string().min(1).nullable(),
    partNumber: z.string().min(1).nullable(),
    brand: z.string().min(1).nullable(),
  }),
  vendor: z.object({
    no: z.string().min(1),
    name: z.string().min(1).nullable(),
  }),
  quantity: decimalStringSchema,
  /** The quantity times the unit cost. Masked with the item's cost, which it gives away. */
  amount: maskedFieldSchema,
  currencyCode: z.string().length(3),
  /** Who asked for it, and when. Null while it is a draft or only suggested. */
  requestedBy: z.string().min(1).nullable(),
  requestedAt: z.iso.datetime().nullable(),
  /** Null while a draft has no day yet. */
  needBy: z.iso.date().nullable(),
  /** Business Central's number of the purchase order it became. Null until there is one, also after the vendor PO was marked as placed. */
  purchaseOrderNo: z.string().min(1).nullable(),
});
export type SprRow = z.infer<typeof sprRowSchema>;

export const sprListSchema = mixedPageEnvelope(sprRowSchema);
export type SprList = z.infer<typeof sprListSchema>;
