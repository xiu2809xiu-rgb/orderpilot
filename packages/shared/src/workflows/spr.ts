import { z } from "zod";
import { decimalStringSchema } from "../money.js";
import { recordRefSchema } from "../record-number.js";
import { roleSchema } from "../roles.js";
import { approvalUserSetupSchema } from "../governance/approval.js";
import { maskedFieldSchema } from "../governance/masking.js";
import { paymentTypeSchema } from "../governance/payment.js";
import { mockRecordedSchema, orderNoSchema } from "./common.js";

export const sprNumberSchema = z
  .string()
  .regex(/^SPR-\d{8}-\d{4,}$/, "Use a number like SPR-20261102-0001");

export const sprParamsSchema = z.object({ recordNo: sprNumberSchema });

/**
 * Where a field's value came from. A suggestion is a value the system worked
 * out for the person to approve: it is never final until they do.
 */
export const FIELD_ORIGINS = ["suggested", "default", "person"] as const;

export const sprFieldSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  value: z.string(),
  origin: z.enum(FIELD_ORIGINS),
  required: z.boolean(),
});
export type SprField = z.infer<typeof sprFieldSchema>;

/**
 * The stock figures a pre-fill is worked out from. Available stock is Business Central's
 * Inventory, minus Qty. on Sales Order, plus Qty. on Purch. Order.
 */
export const sprBasisSchema = z
  .object({
    /** What the order behind it wants; null when no order is behind the SPR (ADR 0049). */
    ordered: decimalStringSchema.nullable(),
    inventory: decimalStringSchema,
    qtyOnSalesOrder: decimalStringSchema,
    qtyOnPurchOrder: decimalStringSchema,
    availableStock: decimalStringSchema,
    /** What that order is short of; null together with `ordered`. */
    shortfall: decimalStringSchema.nullable(),
    /** Units sold a month, averaged over the last three months (Spectra, 5 Nov). */
    runRate3m: decimalStringSchema,
    /** Inventory over the run rate, in months; null when nothing sold. */
    monthsOfCover: decimalStringSchema.nullable(),
  })
  .refine((basis) => (basis.ordered === null) === (basis.shortfall === null), {
    error: "Give what was ordered and the shortfall together, or neither",
    path: ["shortfall"],
  });
export type SprBasis = z.infer<typeof sprBasisSchema>;

export const SPR_DECISIONS = ["approved", "rejected"] as const;

/**
 * Where an SPR is. A sample's belongs to an order and has three of these:
 * suggested and not raised yet, with the approvers, or decided. An SPR raised
 * from stock (#251, point 1) is never a suggestion here, and passes through the
 * coordinator on its way to the approvers and on its way back.
 */
export const SPR_STAGES = [
  "suggested",
  "with-coordinator",
  "with-approvers",
  "decided",
  /** Approved and back with the product manager, whose vendor PO it waits for. */
  "handed-back",
  /** The vendor PO is placed. */
  "ordered",
  "withdrawn",
] as const;

/** An SPR as the server builds it, with its cost and amount in plain form. */
export const unmaskedSprDetailSchema = z.object({
  ref: recordRefSchema,
  orderNo: orderNoSchema.nullable(),
  requestedBy: z.object({ name: z.string().min(1), role: roleSchema }),
  requestedAt: z.iso.datetime(),
  vendor: z.object({ no: z.string().min(1), name: z.string().min(1) }),
  item: z.object({ no: z.string().min(1), description: z.string().min(1) }),
  quantity: decimalStringSchema,
  unitCost: decimalStringSchema,
  /** Quantity times unit cost: what the approver's purchase limit is set against. */
  amount: decimalStringSchema,
  currencyCode: z.string().length(3),
  basis: sprBasisSchema,
  fields: z.array(sprFieldSchema),
  /** The approver in Business Central's Approval User Setup shape, from area 4's policy. */
  approver: z.object({
    displayName: z.string().min(1),
    setup: approvalUserSetupSchema,
  }),
  substituteName: z.string().min(1).nullable(),
  /** The name of the person behind `approver.setup.approverId`, who is told when the approver does not act. */
  escalatesToName: z.string().min(1).nullable(),
  /** Who it went to, when it was above someone's limit. It still waits for a decision. */
  passedTo: z
    .object({
      name: z.string().min(1),
      byName: z.string().min(1),
      at: z.iso.datetime(),
      /** What the person who passed it on would have decided, and why. Nothing was decided. */
      askedOutcome: z.enum(SPR_DECISIONS),
      comment: z.string(),
      /** True when the person reading is who it waits for. */
      youDecide: z.boolean(),
    })
    .nullable()
    .optional(),
  /**
   * Who may decide it: the approver group, any one of whom decides (ADR 0056).
   * Each is an id and a name only. `reason` says why the list is empty. Absent
   * for a sample the workflow does not run.
   */
  approverGroup: z
    .object({
      approvers: z.array(
        z.object({ userId: z.uuid(), displayName: z.string().min(1) }),
      ),
      reason: z.string().nullable(),
    })
    .optional(),
  stage: z.enum(SPR_STAGES).optional(),
  /** The product manager's Raise task, while the SPR is a suggestion they hold. */
  raiseTaskId: z.uuid().nullable().optional(),
  /** When the decision is due, while it waits for one. */
  due: z
    .object({ dueAt: z.iso.datetime(), overdue: z.boolean() })
    .nullable()
    .optional(),
  /** False for a sample the workflow does not run, which nobody can decide. */
  decidable: z.boolean().optional(),
  /** Null until someone decides. */
  decision: z
    .object({
      outcome: z.enum(SPR_DECISIONS),
      by: z.string().min(1),
      comment: z.string(),
      at: z.iso.datetime(),
    })
    .nullable(),
});
export type UnmaskedSprDetail = z.infer<typeof unmaskedSprDetailSchema>;

/**
 * What the SPR route sends (#382): the SPR, with its unit cost and amount
 * masked for the role of the person asking. Both are the item's cost, the
 * amount being the quantity times it, so they follow the item cost's rule,
 * not the selling price's. The unmasked SPR above keeps the plain figures
 * for the server's own use: raising an SPR stores its amount, and a decision
 * is judged against that stored amount. Only what leaves the server is
 * masked. The plain names stay, because they are what the screen reads.
 */
export const sprDetailSchema = unmaskedSprDetailSchema.extend({
  unitCost: maskedFieldSchema,
  amount: maskedFieldSchema,
});
export type SprDetail = z.infer<typeof sprDetailSchema>;

export const sprDecisionInputSchema = z.object({
  comment: z.string().trim().min(1, "Say why").max(500),
});
export type SprDecisionInput = z.infer<typeof sprDecisionInputSchema>;

export const sprDecisionResultSchema = mockRecordedSchema.extend({
  recordNo: sprNumberSchema,
  outcome: z.enum(SPR_DECISIONS),
  /** The comment as it was understood, so the screen can show it was heard. */
  comment: z.string(),
  /** Set when it was above the person's limit: nothing was decided, and it went to this person. */
  passedToName: z.string().min(1).optional(),
});
export type SprDecisionResult = z.infer<typeof sprDecisionResultSchema>;

/** What an Undo of a decision answers: the SPR is waiting for a decision again. */
export const sprDecisionUndoResultSchema = mockRecordedSchema.extend({
  recordNo: sprNumberSchema,
});
export type SprDecisionUndoResult = z.infer<typeof sprDecisionUndoResultSchema>;

/** What a move of an SPR's own flow answers: the coordinator's two, and a withdrawal. */
export const sprMoveResultSchema = mockRecordedSchema.extend({
  recordNo: sprNumberSchema,
  /** Where the SPR is now. */
  stage: z.enum(SPR_STAGES),
});
export type SprMoveResult = z.infer<typeof sprMoveResultSchema>;

/** Whoever raised an SPR says why they take it back. It cannot be undone. */
export const sprWithdrawInputSchema = z.object({
  reason: z.string().trim().min(1, "Say why").max(500),
});
export type SprWithdrawInput = z.infer<typeof sprWithdrawInputSchema>;

export const paymentResultSchema = mockRecordedSchema.extend({
  orderNo: orderNoSchema,
  /** The confirmation's id, which the Undo route takes. */
  paymentId: z.uuid(),
  paymentType: paymentTypeSchema,
});
export type PaymentResult = z.infer<typeof paymentResultSchema>;

export const paymentUndoParamsSchema = z.object({
  orderNo: orderNoSchema,
  paymentId: z.uuid(),
});

export const paymentUndoResultSchema = mockRecordedSchema.extend({
  orderNo: orderNoSchema,
  paymentId: z.uuid(),
});
export type PaymentUndoResult = z.infer<typeof paymentUndoResultSchema>;
