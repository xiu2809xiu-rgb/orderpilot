import { z } from "zod";
import {
  poDocumentFieldKeySchema,
  documentReviewStatusSchema,
} from "./document-fields.js";
import { decimalStringSchema } from "./money.js";
import { documentTypeSchema } from "./order.js";

// The data of the events document.confirmed and document.reopened (ADR 0087).
// A proposal until the four owners agree it. Area 1 publishes, area 3 reads.

/** How a printed part number met Business Central's item numbers. */
export const DOCUMENT_LINE_MATCH_STATUSES = [
  "MATCHED",
  "POSSIBLE",
  "UNMATCHED",
] as const;
export const documentLineMatchStatusSchema = z.enum(
  DOCUMENT_LINE_MATCH_STATUSES,
);
export type DocumentLineMatchStatus = z.infer<
  typeof documentLineMatchStatusSchema
>;

/**
 * One kept line of a confirmed document. A line a person marked "Not a line"
 * is left out. `itemNo` is null until the part number is matched to a Business
 * Central item, and a rule never passes a line that has none. Money and
 * quantities are decimal strings, never numbers, so a rule can compare them
 * exactly.
 */
export const confirmedDocumentLineSchema = z.object({
  lineIndex: z.int().min(0),
  partNumber: z.string().min(1),
  itemNo: z.string().min(1).nullable(),
  matchStatus: documentLineMatchStatusSchema,
  quantity: decimalStringSchema,
  unitPrice: decimalStringSchema,
  amount: decimalStringSchema,
});
export type ConfirmedDocumentLine = z.infer<typeof confirmedDocumentLineSchema>;

/**
 * One field as a person decided it. Only `finalValue` may feed a check.
 * `readValue`, `confidence` and `reviewStatus` travel as evidence, to show and
 * to audit, and never change a pass or a fail. `id` is area 1's field id, so
 * the page and the box are found through area 1.
 */
export const confirmedDocumentFieldSchema = z.object({
  id: z.string().min(1),
  key: poDocumentFieldKeySchema,
  finalValue: z.string(),
  readValue: z.string().nullable(),
  confidence: z.number().min(0).lt(1),
  reviewStatus: documentReviewStatusSchema,
  page: z.int().min(1).nullable(),
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable(),
});
export type ConfirmedDocumentField = z.infer<
  typeof confirmedDocumentFieldSchema
>;

const handoffShape = {
  documentId: z.uuid(),
  documentType: documentTypeSchema,
  documentVersion: z.int().min(1),
  confirmedAt: z.iso.datetime(),
  confirmedById: z.uuid(),
  /** Null until the document is linked to an order. */
  orderNo: z.string().min(1).nullable(),
  currency: z.string().length(3),
  lines: z.array(confirmedDocumentLineSchema),
  fields: z.array(confirmedDocumentFieldSchema),
};

/**
 * The data of `document.confirmed`, published through the outbox in the
 * transaction that confirms the document. Only `finalValue` of a field or a
 * line may feed a check: `readValue`, `confidence` and `reviewStatus` are
 * evidence only. Leaving out dropped lines is the publisher's rule: this schema
 * cannot tell a dropped line's fields from a kept one's.
 */
export const documentConfirmedDataSchema = z.object(handoffShape);
export type DocumentConfirmedData = z.infer<typeof documentConfirmedDataSchema>;

/**
 * The data of `document.reopened`: the same shape, as it stood when it was
 * reopened. Area 3 marks every result computed from that `documentVersion`
 * as stale; the next `document.confirmed` brings the new values.
 */
export const documentReopenedDataSchema = z.object(handoffShape);
export type DocumentReopenedData = z.infer<typeof documentReopenedDataSchema>;
