import { z } from "zod";
import { dataEnvelope } from "./envelope.js";
import type { DocumentType } from "./order.js";

// What reading the type of a document found (A-1, ADR 0095). Only zod, the
// envelope and a type are imported: documents.ts imports this file for the
// view, and document-fields.ts imports documents.ts, so any import back
// would make a cycle.

/**
 * The seven types a reader tells apart. The other seven of DOCUMENT_TYPES are
 * read as OTHER, because nothing downstream uses them yet.
 */
export const CLASSIFIED_DOCUMENT_TYPES = [
  "CUSTOMER_PO",
  "PROFORMA_INVOICE",
  "SALES_INVOICE",
  "PACKING_LIST",
  "AWB",
  "BILL_OF_LADING",
  "OTHER",
] as const satisfies readonly DocumentType[];
export const classifiedDocumentTypeSchema = z.enum(CLASSIFIED_DOCUMENT_TYPES);
export type ClassifiedDocumentType = z.infer<
  typeof classifiedDocumentTypeSchema
>;

// ---- The types that have a field set (A-2, ADR 0096) ----
// Here, not in document-fields.ts, because documents.ts needs them for the view
// and document-fields.ts imports documents.ts.

/**
 * The types that have a field set. AWB, BILL_OF_LADING and OTHER stay unread.
 * Written out so `z.enum` sees literals.
 */
export const READABLE_DOCUMENT_TYPES = [
  "CUSTOMER_PO",
  "PROFORMA_INVOICE",
  "SALES_INVOICE",
  "PACKING_LIST",
] as const satisfies readonly ClassifiedDocumentType[];
export const readableDocumentTypeSchema = z.enum(READABLE_DOCUMENT_TYPES);
export type ReadableDocumentType = z.infer<typeof readableDocumentTypeSchema>;

export function isReadable(type: string): type is ReadableDocumentType {
  return (READABLE_DOCUMENT_TYPES as readonly string[]).includes(type);
}

/**
 * The readable types whose reader is switched on. Each switch is one line
 * here, and the routing, the type decision, the confirm rule and the web's
 * notes all read it, so a reader is never half on.
 */
export const DOCUMENT_TYPES_READ_NOW: readonly ReadableDocumentType[] = [
  "CUSTOMER_PO",
  "PROFORMA_INVOICE",
  "SALES_INVOICE",
  "PACKING_LIST",
];

/**
 * Why a type has the confidence it has, in the order of the field reasons,
 * with the two codes that only a type has after reader_unsure, among the
 * other caps of 0.6.
 */
export const DOCUMENT_TYPE_REASONS = [
  "not_found_on_page",
  "hidden_text",
  "instruction_text",
  "line_unsure",
  "reader_unsure",
  "title_does_not_name_type",
  "cited_words_not_a_title",
  "line_faint",
  "close_match",
  "reader_probable",
  "found_elsewhere",
  "document_hidden_text",
  "document_instruction_text",
  "text_read_by_model",
  "matched_ignoring_spacing",
  "ids_dropped",
  "found_where_pointed",
] as const;
export type DocumentTypeReason = (typeof DOCUMENT_TYPE_REASONS)[number];

/** The words of what the server found at the cited pieces (a field's "not_printed" cannot apply). */
export const DOCUMENT_TYPE_EVIDENCE = [
  "exact",
  "normalised",
  "relocated",
  "close",
  "absent",
] as const;
export type DocumentTypeEvidence = (typeof DOCUMENT_TYPE_EVIDENCE)[number];

export const documentClassificationSchema = z.object({
  /** What the reader said: a draft until `decision` is set. */
  type: classifiedDocumentTypeSchema,
  /** 0 to 0.98: a type is never certain. */
  confidence: z.number().min(0).lt(1),
  uncertain: z.boolean(),
  reasons: z.array(z.enum(DOCUMENT_TYPE_REASONS)),
  /** Confirm type is refused: the type was read from text a person may not see. */
  mustBeChosen: z.boolean(),
  /** Where the cited words are printed, never the words. */
  page: z.int().min(1).nullable(),
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable(),
  segmentIds: z.array(z.string()),
  reader: z.object({
    mock: z.boolean(),
    model: z.string(),
    promptVersion: z.string(),
    readAt: z.iso.datetime(),
  }),
  decision: z
    .object({
      type: classifiedDocumentTypeSchema,
      decidedAt: z.iso.datetime(),
      decidedById: z.uuid(),
    })
    .nullable(),
});
export type DocumentClassification = z.infer<
  typeof documentClassificationSchema
>;

export const documentClassificationResponseSchema = dataEnvelope(
  documentClassificationSchema,
);
