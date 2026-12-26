import { z } from "zod";
import { apiPath } from "./auth-routes.js";
import {
  DOCUMENT_EXTRACTION_WARNINGS,
  type DocumentExtractionWarning,
} from "./document-fields.js";
import { DOCUMENT_BLOCKING_WARNINGS } from "./document-review.js";
import { dataEnvelope } from "./envelope.js";

// An order made from a confirmed customer PO (P-55). The seed is what a person
// confirmed on the document, matched to Business Central numbers and held back
// where an order could not take it as it stands. Nothing here is written: the
// person saves the order (POST /orders with `sourceDocument`). This file must
// not import orders.ts, because orders.ts imports `orderSourceDocumentSchema`.

// ---- Warnings a person checks -----------------------------------------------------------

/** The warnings that do not stop Confirm: a person ticks that they checked the lines. */
export type DocumentNonBlockingWarning = Exclude<
  DocumentExtractionWarning,
  (typeof DOCUMENT_BLOCKING_WARNINGS)[number]
>;

/** Derived from the two source lists, never retyped, so a new warning lands on the right side. */
export const DOCUMENT_NON_BLOCKING_WARNINGS: readonly DocumentNonBlockingWarning[] =
  DOCUMENT_EXTRACTION_WARNINGS.filter(
    (warning): warning is DocumentNonBlockingWarning =>
      !(DOCUMENT_BLOCKING_WARNINGS as readonly string[]).includes(warning),
  );

export const documentNonBlockingWarningSchema = z
  .enum(DOCUMENT_EXTRACTION_WARNINGS)
  .exclude(DOCUMENT_BLOCKING_WARNINGS);

// ---- Matching ---------------------------------------------------------------------------

/** What a number was matched on. Null when nothing matched. */
export const SEED_MATCHED_ON = [
  "customer_no",
  "item_no",
  "part_number",
  "vendor_item_no",
] as const;
export const seedMatchedOnSchema = z.enum(SEED_MATCHED_ON);
export type SeedMatchedOn = z.infer<typeof seedMatchedOnSchema>;

/** Why a record is offered as a possible match. It is never picked for the person. */
export const SEED_POSSIBLE_BASES = [
  "name",
  "identifier_slips",
  "shared_identifier",
  "description",
] as const;
export const seedPossibleBasisSchema = z.enum(SEED_POSSIBLE_BASES);
export type SeedPossibleBasis = z.infer<typeof seedPossibleBasisSchema>;

export const seedPossibleMatchSchema = z.object({
  no: z.string(),
  name: z.string(),
  basis: seedPossibleBasisSchema,
});
export type SeedPossibleMatch = z.infer<typeof seedPossibleMatchSchema>;

/**
 * Its own shape, not the `masterMatchSchema` of area 3: the printed side may be
 * empty here, and a possible match says what made it one.
 */
export const seedMatchSchema = z.object({
  printedNo: z.string().nullable(),
  printedName: z.string().nullable(),
  matchedNo: z.string().nullable(),
  matchedName: z.string().nullable(),
  matchedOn: seedMatchedOnSchema.nullable(),
  possibleMatches: z.array(seedPossibleMatchSchema),
});
export type SeedMatch = z.infer<typeof seedMatchSchema>;

// ---- Problems ---------------------------------------------------------------------------

/** The first five stop the order from being saved as seeded; the last two are shown and do not. */
export const ORDER_SEED_PROBLEMS = [
  "currency_not_usd",
  "po_number_missing",
  "po_number_too_long",
  "too_many_lines",
  "no_lines",
  /** The required date is before the PO date: the shipment date is left empty. */
  "dates_out_of_order",
  /** The form starts on today's date, as a new order does. */
  "po_date_missing",
] as const;
export const orderSeedProblemSchema = z.enum(ORDER_SEED_PROBLEMS);
export type OrderSeedProblem = z.infer<typeof orderSeedProblemSchema>;

export const ORDER_SEED_BLOCKING_PROBLEMS = [
  "currency_not_usd",
  "po_number_missing",
  "po_number_too_long",
  "too_many_lines",
  "no_lines",
] as const satisfies readonly OrderSeedProblem[];

/** A value that the order cannot hold is left empty, with one of these on the line. */
export const ORDER_SEED_LINE_PROBLEMS = [
  "part_number_missing",
  "price_missing",
  /** A third or fourth decimal that is not zero: an order price holds two. Never rounded. */
  "price_more_decimals",
  "price_invalid",
  "quantity_missing",
  "quantity_invalid",
] as const;
export const orderSeedLineProblemSchema = z.enum(ORDER_SEED_LINE_PROBLEMS);
export type OrderSeedLineProblem = z.infer<typeof orderSeedLineProblemSchema>;

// ---- The seed ---------------------------------------------------------------------------

export const orderSeedLineSchema = z.object({
  lineIndex: z.int().min(0),
  /** What was printed and confirmed, for the person to judge the match by. */
  partNumber: z.string().nullable(),
  description: z.string().nullable(),
  /** The quantity and price as the order holds them: null where a problem says why. */
  quantity: z.string().nullable(),
  unitPrice: z.string().nullable(),
  /** The confirmed figures as printed, so the panel can show what was left empty. */
  printedQuantity: z.string().nullable(),
  printedUnitPrice: z.string().nullable(),
  item: seedMatchSchema,
  problems: z.array(orderSeedLineProblemSchema),
});
export type OrderSeedLine = z.infer<typeof orderSeedLineSchema>;

export const orderSeedDocumentSchema = z.object({
  id: z.uuid(),
  version: z.int().min(1),
  fileName: z.string(),
  confirmedAt: z.iso.datetime(),
  confirmedByName: z.string().nullable(),
  /** The non-blocking warnings the document holds: Save needs them checked. */
  warnings: z.array(documentNonBlockingWarningSchema),
});

export const orderSeedSchema = z.object({
  document: orderSeedDocumentSchema,
  externalDocumentNo: z.string().nullable(),
  orderDate: z.iso.date().nullable(),
  shipmentDate: z.iso.date().nullable(),
  currencyCode: z.string().nullable(),
  customer: seedMatchSchema,
  lines: z.array(orderSeedLineSchema),
  problems: z.array(orderSeedProblemSchema),
  /** True when any problem stops the order. */
  blocked: z.boolean(),
});
export type OrderSeed = z.infer<typeof orderSeedSchema>;
export const orderSeedResponseSchema = dataEnvelope(orderSeedSchema);

// ---- Refusals ---------------------------------------------------------------------------

/**
 * The codes of a refusal by the order path, in `details[].message`. The words
 * are fixed and never carry the PO number. `order_made` and `file_ordered`
 * carry the existing order's number on a second detail (DUPLICATE_ORDER_PATH).
 */
export const ORDER_FROM_DOCUMENT_REFUSALS = [
  "not_confirmed",
  "not_a_customer_po",
  "order_made",
  "file_ordered",
  "stale",
  "po_number_differs",
  "currency_not_usd",
  "warnings_not_checked",
] as const;
export const orderFromDocumentRefusalSchema = z.enum(
  ORDER_FROM_DOCUMENT_REFUSALS,
);
export type OrderFromDocumentRefusal = z.infer<
  typeof orderFromDocumentRefusalSchema
>;

// ---- The create body's part ------------------------------------------------------------------

/** The `sourceDocument` of POST /orders: the document, the version the person saw, the warnings they checked. */
export const orderSourceDocumentSchema = z.object({
  id: z.uuid(),
  version: z.int().min(1),
  warningsChecked: z
    .array(documentNonBlockingWarningSchema)
    .max(DOCUMENT_NON_BLOCKING_WARNINGS.length)
    .refine((list) => new Set(list).size === list.length, {
      error: "Each warning is checked once",
    }),
});
export type OrderSourceDocument = z.infer<typeof orderSourceDocumentSchema>;

// ---- The order's source read ------------------------------------------------------------

/**
 * What an order says about the document it was made from. A person other than
 * the uploader learns only that it was made from a customer PO: no id, no file
 * name, and never who confirmed it (R5).
 */
export const orderSourceReadSchema = z.object({
  mine: z.boolean(),
  documentId: z.uuid().nullable(),
  fileName: z.string().nullable(),
  confirmedAt: z.iso.datetime(),
  /** True only when the viewer owns the document and confirmed it. */
  confirmedByYou: z.boolean(),
});
export type OrderSourceRead = z.infer<typeof orderSourceReadSchema>;
/** Null for an order that was typed in, or a sample. */
export const orderSourceResponseSchema = dataEnvelope(
  orderSourceReadSchema.nullable(),
);

/** The path of the seed: /api/v1/orders/from-document/<documentId>. */
export function orderFromDocumentPath(documentId: string): string {
  return apiPath(`/orders/from-document/${documentId}`);
}

/** The path of an order's source read: /api/v1/orders/<orderNo>/source-document. */
export function orderSourceDocumentPath(orderNo: string): string {
  return apiPath(`/orders/${orderNo}/source-document`);
}
