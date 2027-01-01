// The contract of an SPR's draft (ADR 0140): one item that somebody wants to
// buy, before it is a request to anybody. It never says where an SPR stands
// once it is submitted: that is area 2's. The list of all of them is in
// `sprs.ts`.

import { z } from "zod";
import { dataEnvelope } from "./envelope.js";
import { maskedFieldSchema } from "./governance/masking.js";
import { navisionNoSchema } from "./master-data.js";
import { decimalStringSchema } from "./money.js";
import { sprRowSchema } from "./sprs.js";
import { stockCoverSchema } from "./stock-cover.js";

/** Whether a draft can still be changed. */
export const SPR_CAPTURE_STATES = ["draft", "void"] as const;
export const sprCaptureStateSchema = z.enum(SPR_CAPTURE_STATES);
export type SprCaptureState = z.infer<typeof sprCaptureStateSchema>;

/**
 * Above zero, with three decimals at most. Nine digits before the point here
 * and six in a cost keep every amount within what the app can hold. So nothing
 * is ever refused for its amount, and nobody can find a cost that they may not
 * see by trying quantities.
 */
export const SPR_QUANTITY_PATTERN = /^(?!0+(\.0+)?$)\d{1,9}(\.\d{1,3})?$/;
/** Above zero, in dollars and cents. */
export const SPR_UNIT_COST_PATTERN = /^(?!0+(\.0+)?$)\d{1,6}(\.\d{1,2})?$/;
export const SPR_REASON_MAX_LENGTH = 500;
/** An ISO date may name the year 0, and the database has none. */
export const SPR_NEED_BY_FROM = "2000-01-01";

// As for an order (`orders.ts`): no `.default` and no `.transform`, which
// `.partial()` and the OpenAPI writer do not take.
const sprDraftFields = z.object({
  itemNo: navisionNoSchema,
  vendorNo: navisionNoSchema,
  quantity: z
    .string()
    .regex(
      SPR_QUANTITY_PATTERN,
      "Use a quantity above zero with at most three decimals.",
    ),
  /** Left out, the cost on the item's card counts. Refused for a role that may not see a cost. */
  unitCost: z
    .string()
    .regex(
      SPR_UNIT_COST_PATTERN,
      "Use a cost above zero in dollars and cents, such as 12.50.",
    )
    .optional(),
  /** Why it is needed. A draft may still be without. */
  reason: z.string().trim().max(SPR_REASON_MAX_LENGTH),
  /** The day it is needed by. A draft may still be without. */
  needBy: z.iso
    .date({ error: "Use a day that exists, such as 2027-02-01.", abort: true })
    .refine((day) => day >= SPR_NEED_BY_FROM, {
      error: `Use a day from ${SPR_NEED_BY_FROM} on.`,
    })
    .nullable(),
});

export const createSprSchema = sprDraftFields;
export type CreateSprBody = z.infer<typeof createSprSchema>;

/** Only the fields sent change. `version` is the one that was read before. */
export const patchSprSchema = sprDraftFields
  .partial()
  .extend({ version: z.int().min(1) })
  .refine((body) => Object.keys(body).some((key) => key !== "version"), {
    error: "Send at least one field to change",
  });
export type PatchSprBody = z.infer<typeof patchSprSchema>;

export const voidSprSchema = z.object({
  version: z.int().min(1),
  reason: z.string().trim().min(1).max(SPR_REASON_MAX_LENGTH),
});
export type VoidSprBody = z.infer<typeof voidSprSchema>;

/** The stock of the item when the draft was last saved, and how long it lasted then. */
export const sprStockSchema = z.object({
  inventory: decimalStringSchema,
  qtyOnSalesOrder: decimalStringSchema,
  qtyOnPurchOrder: decimalStringSchema,
  availableStock: decimalStringSchema,
  /** Its state says why there is no figure, when there is none. */
  cover: stockCoverSchema.pick({
    state: true,
    monthsOfCover: true,
    sold3m: true,
    runRate3m: true,
  }),
  /** When these were read: whoever decides later sees how old they are. */
  readAt: z.iso.datetime(),
});
export type SprStock = z.infer<typeof sprStockSchema>;

export const sprDraftSchema = sprRowSchema
  .pick({
    recordNo: true,
    item: true,
    vendor: true,
    quantity: true,
    amount: true,
    currencyCode: true,
    needBy: true,
  })
  .extend({
    state: sprCaptureStateSchema,
    /** Masked as the item's own cost is, and the amount with it. */
    unitCost: maskedFieldSchema,
    reason: z.string(),
    stock: sprStockSchema,
    /** Counts the saves. Send it with a change, so that a stale one is refused. */
    version: z.int().min(1),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  });
export type SprDraftDetail = z.infer<typeof sprDraftSchema>;

/** A draft is real, so unlike the list it carries no `meta.mock`. */
export const sprDraftResponseSchema = dataEnvelope(sprDraftSchema);
