import { z } from "zod";
import { maskedFieldSchema } from "../governance/masking.js";
import { decimalStringSchema } from "../money.js";
import { documentTypeSchema } from "../order.js";
import { roleSchema } from "../roles.js";
import { orderNoSchema } from "./common.js";
import { orderCancellationSchema } from "./order-cancel.js";
import { paymentRecordSchema } from "./payment.js";
import { orderPiSchema } from "./pi.js";

/**
 * A step on the way an order takes. `state` says where the order is on that
 * step for display; it is not the order's status, which only Azri's state
 * machine will hold.
 */
export const STEP_STATES = ["done", "current", "upcoming", "skipped"] as const;

export const orderStepSchema = z.object({
  /** Stable key, such as `payment-confirmed`. The screen's text is keyed by it. */
  key: z.string().regex(/^[a-z][a-z0-9-]*$/),
  ownerRole: roleSchema,
  state: z.enum(STEP_STATES),
  /** A step that only some orders need, such as SPR approval. */
  optional: z.boolean(),
  dueAt: z.iso.datetime().nullable(),
  completedAt: z.iso.datetime().nullable(),
  overdue: z.boolean(),
});
export type OrderStep = z.infer<typeof orderStepSchema>;

export const TIMELINE_KINDS = [
  "order.received",
  "step.completed",
  "task.created",
  "reminder.sent",
  "payment.confirmed",
] as const;

export const orderTimelineEventSchema = z.object({
  id: z.uuid(),
  at: z.iso.datetime(),
  kind: z.enum(TIMELINE_KINDS),
  actor: z.object({
    kind: z.enum(["user", "system"]),
    name: z.string().min(1),
  }),
  summary: z.string().min(1),
});
export type OrderTimelineEvent = z.infer<typeof orderTimelineEventSchema>;

/**
 * What Finance needs beside the steps: the prepayment asked for and what was
 * confirmed. This is the plain figure, which only the read model and the
 * machine hold; a route sends `orderPaymentSchema` below (#275).
 */
export const unmaskedOrderPaymentSchema = z.object({
  prepaymentPercent: decimalStringSchema,
  amountDue: decimalStringSchema.nullable(),
  confirmations: z.array(paymentRecordSchema),
});
export type UnmaskedOrderPayment = z.infer<typeof unmaskedOrderPaymentSchema>;

/**
 * What the flow route sends: the amount due and each confirmed amount are
 * masked fields, masked for the role of the person asking, as an order's
 * amount is on the Orders page. So is each bank reference: a person types it,
 * so it can hold a figure. The rest of a confirmation is unchanged. It keeps
 * the plain name because it is what every screen reads.
 */
export const orderPaymentSchema = z.object({
  prepaymentPercent: decimalStringSchema,
  amountDue: maskedFieldSchema.nullable(),
  confirmations: z.array(
    paymentRecordSchema.omit({ amount: true, reference: true }).extend({
      amount: maskedFieldSchema,
      reference: maskedFieldSchema,
    }),
  ),
});
export type OrderPayment = z.infer<typeof orderPaymentSchema>;

/** Where one of the order's documents stands: received and confirmed, received and waiting for a person, or still expected. */
export const ORDER_DOCUMENT_STATUSES = [
  "confirmed",
  "to-confirm",
  "expected",
] as const;

/** A document on the order, so the order page can list what came in and what is still awaited. */
export const orderFlowDocumentSchema = z.object({
  id: z.string().min(1),
  type: documentTypeSchema,
  /** The number printed on it; null while it is only expected. */
  number: z.string().min(1).nullable(),
  status: z.enum(ORDER_DOCUMENT_STATUSES),
  receivedAt: z.iso.datetime().nullable(),
  /** When an expected document is due. */
  dueDate: z.iso.date().nullable(),
});
export type OrderFlowDocument = z.infer<typeof orderFlowDocumentSchema>;

/** One line as the product manager judges it at the stock check: what it asks for, beside what is available. */
export const stockCheckLineSchema = z.object({
  lineNo: z.number().int().nonnegative(),
  itemNo: z.string().min(1),
  description: z.string(),
  quantity: decimalStringSchema,
  /** Business Central's available stock for the item; null when master data has no such item. */
  availableStock: decimalStringSchema.nullable(),
});
export type StockCheckLine = z.infer<typeof stockCheckLineSchema>;

/**
 * The product manager's stock check (#251, point 4), on an order the state
 * machine runs, while the check is open or its answer still stands: before the
 * PI goes, or while the short-stock hold keeps the order. It carries no price.
 */
export const orderStockCheckSchema = z.object({
  /** The answer; null while the check is open. */
  stockCoversOrder: z.boolean().nullable(),
  lines: z.array(stockCheckLineSchema),
  /** Whether Support may cancel the order now: only while the short-stock hold alone keeps it. */
  cancellable: z.boolean(),
});
export type OrderStockCheck = z.infer<typeof orderStockCheckSchema>;

const orderFlowShape = {
  order: z.object({
    no: orderNoSchema,
    sellToCustomerNo: z.string().min(1),
    customerName: z.string().min(1),
    /** The customer's PO number. */
    externalDocumentNo: z.string().min(1),
    orderDate: z.iso.date(),
  }),
  steps: z.array(orderStepSchema),
  timeline: z.array(orderTimelineEventSchema),
  documents: z.array(orderFlowDocumentSchema),
  /** The PI once it has been sent, on an order the state machine runs. */
  pi: orderPiSchema.nullable().optional(),
  /** The stock check while it is open or its answer stands, on an order the state machine runs. */
  stockCheck: orderStockCheckSchema.nullable().optional(),
  /** Why and when the order was cancelled, on an order the state machine runs. */
  cancelled: orderCancellationSchema.nullable().optional(),
};

/** The flow with its payment figures in full. Never leaves the server: the name says so. */
export const unmaskedOrderFlowSchema = z.object({
  ...orderFlowShape,
  payment: unmaskedOrderPaymentSchema,
});
export type UnmaskedOrderFlow = z.infer<typeof unmaskedOrderFlowSchema>;

/** What the flow route sends. */
export const orderFlowSchema = z.object({
  ...orderFlowShape,
  payment: orderPaymentSchema,
});
export type OrderFlow = z.infer<typeof orderFlowSchema>;

export const orderParamsSchema = z.object({ orderNo: orderNoSchema });
