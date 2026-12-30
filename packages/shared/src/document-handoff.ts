import { z } from "zod";
import { isReadable } from "./document-classification.js";
import {
  DOCUMENT_FIELD_SETS,
  documentFieldKeySchema,
  documentReviewStatusSchema,
  type DocumentFieldKey,
  type DocumentFieldSet,
} from "./document-fields.js";
import { decimalStringSchema } from "./money.js";
import { documentTypeSchema } from "./order.js";

// The data of the events document.confirmed and document.reopened (ADR 0087,
// ADR 0111). Area 1 publishes them through the outbox and area 3 reads them.
// The shape stays a proposal until the four owners agree it.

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
 * is left out. `itemNo` is null when the part number matched no Business
 * Central item, and a rule never passes a line that has none. Money and
 * quantities are decimal strings, never numbers, so a rule can compare them
 * exactly. A packing list prints no price: its `unitPrice` and `amount` are
 * null, which reads as "does not apply", never as a pass or a fail.
 */
export const confirmedDocumentLineSchema = z.object({
  lineIndex: z.int().min(0),
  partNumber: z.string().min(1),
  itemNo: z.string().min(1).nullable(),
  matchStatus: documentLineMatchStatusSchema,
  quantity: decimalStringSchema,
  unitPrice: decimalStringSchema.nullable(),
  amount: decimalStringSchema.nullable(),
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
  key: documentFieldKeySchema,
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

/** What is wrong with a value its type always has, or never has. Null when it fits. */
function misfit(
  set: DocumentFieldSet,
  key: DocumentFieldKey,
  value: string | null,
): string | null {
  if (value !== null) {
    return set.keys.includes(key) ? null : "This document type has none";
  }
  return set.requiredKeys.includes(key)
    ? "This document type always has one"
    : null;
}

/**
 * The data of `document.confirmed`, published through the outbox in the
 * transaction that confirms the document. Only `finalValue` of a field or a
 * line may feed a check: `readValue`, `confidence` and `reviewStatus` are
 * evidence only. Leaving out dropped lines is the publisher's rule: this schema
 * cannot tell a dropped line's fields from a kept one's.
 *
 * What may be null follows the field set of the type. An event with no
 * currency, no line and no field is a document whose fields nobody reads: an
 * AWB or a bill of lading today, and any type that is taken out of
 * DOCUMENT_TYPES_READ_NOW. It says that the document exists and is confirmed.
 *
 * Holds a refinement, so .pick(), .omit() and .partial() throw on it. Use
 * .extend(), which keeps the rule.
 */
export const documentConfirmedDataSchema = z
  .object({
    documentId: z.uuid(),
    documentType: documentTypeSchema,
    /** The version after the confirm. A consumer keeps the highest it has seen. */
    documentVersion: z.int().min(1),
    confirmedAt: z.iso.datetime(),
    confirmedById: z.uuid(),
    /** Null when the document names no order at the time it is confirmed. */
    orderNo: z.string().min(1).nullable(),
    /**
     * The vendor whose paper it is, by Business Central number (#633). Null for
     * every other document: our own papers and a customer's PO. A consumer that
     * compares a PI with a customer's PO leaves a vendor's out. The default is
     * for an event stored before this field was there.
     */
    vendorNo: z.string().min(1).nullable().default(null),
    currency: z.string().length(3).nullable(),
    lines: z.array(confirmedDocumentLineSchema),
    fields: z.array(confirmedDocumentFieldSchema),
  })
  .superRefine((data, ctx) => {
    const refuse = (path: (string | number)[], message: string | null) => {
      if (message !== null) ctx.addIssue({ code: "custom", path, message });
    };
    const nothingRead =
      data.currency === null &&
      data.lines.length === 0 &&
      data.fields.length === 0;
    if (nothingRead) return;
    if (!isReadable(data.documentType)) {
      refuse(["documentType"], "Nobody reads this type's fields");
      return;
    }
    const set = DOCUMENT_FIELD_SETS[data.documentType];
    refuse(["currency"], misfit(set, "currency", data.currency));
    if (data.lines.length === 0) {
      refuse(["lines"], "A document of this type has at least one line");
    }
    data.lines.forEach((line, index) => {
      const price = misfit(set, "lines.unitPrice", line.unitPrice);
      const amount = misfit(set, "lines.amount", line.amount);
      refuse(["lines", index, "unitPrice"], price);
      refuse(["lines", index, "amount"], amount);
    });
  });
export type DocumentConfirmedData = z.infer<typeof documentConfirmedDataSchema>;

/**
 * The data of `document.reopened`. It carries no values: a consumer marks every
 * result it computed from this document at `documentVersion` or an earlier one
 * as stale, and the next `document.confirmed` brings the new values.
 */
export const documentReopenedDataSchema = z.object({
  documentId: z.uuid(),
  documentType: documentTypeSchema,
  /** The version that was reopened, so the last one a confirmed value can come from. */
  documentVersion: z.int().min(1),
  /** Null when the document names no order. */
  orderNo: z.string().min(1).nullable(),
  reopenedAt: z.iso.datetime(),
  reopenedById: z.uuid(),
});
export type DocumentReopenedData = z.infer<typeof documentReopenedDataSchema>;
