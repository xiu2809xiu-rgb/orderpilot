import { z } from "zod";
import { apiPath } from "./auth-routes.js";
import {
  documentClassificationSchema,
  type ClassifiedDocumentType,
} from "./document-classification.js";
import { documentLegibilitySchema, documentStatusSchema } from "./documents.js";
import { dataEnvelope } from "./envelope.js";

// The fields of a customer purchase order, as the extraction rules (ADR 0078)
// name them. Names carry "DOCUMENT" or "PO_DOCUMENT" because FIELD_KINDS and
// DocumentField already belong to the workflow's document config.

/** The keys read once for the whole PO. */
export const PO_DOCUMENT_HEADER_KEYS = [
  "customerName",
  "customerNumber",
  "poNumber",
  "poDate",
  "requiredDate",
  "currency",
  "incoterms",
  "paymentTerms",
  "billTo",
  "shipTo",
  "buyerContact",
] as const;
export type PoDocumentHeaderKey = (typeof PO_DOCUMENT_HEADER_KEYS)[number];

/** The keys read for each item row. */
export const PO_DOCUMENT_LINE_KEYS = [
  "partNumber",
  "description",
  "quantity",
  "unitPrice",
  "amount",
] as const;
export type PoDocumentLineKey = (typeof PO_DOCUMENT_LINE_KEYS)[number];

export const PO_DOCUMENT_TOTAL_KEYS = [
  "subtotal",
  "tax",
  "freight",
  "total",
] as const;
export type PoDocumentTotalKey = (typeof PO_DOCUMENT_TOTAL_KEYS)[number];

/** The keys of the ground truth of the demo documents, written out so `z.enum` sees literals. */
export const PO_DOCUMENT_FIELD_KEYS = [
  "customerName",
  "customerNumber",
  "poNumber",
  "poDate",
  "requiredDate",
  "currency",
  "incoterms",
  "paymentTerms",
  "billTo",
  "shipTo",
  "buyerContact",
  "lines.partNumber",
  "lines.description",
  "lines.quantity",
  "lines.unitPrice",
  "lines.amount",
  "subtotal",
  "tax",
  "freight",
  "total",
] as const;
export const poDocumentFieldKeySchema = z.enum(PO_DOCUMENT_FIELD_KEYS);
export type PoDocumentFieldKey = z.infer<typeof poDocumentFieldKeySchema>;

export const DOCUMENT_FIELD_GROUPS = ["header", "lines", "totals"] as const;
export type DocumentFieldGroup = (typeof DOCUMENT_FIELD_GROUPS)[number];

/**
 * The id of a field as the ground truth writes it: "poNumber", or
 * "lines.unitPrice[0]" for a line key and the line's index from 0.
 */
export function documentFieldId(
  key: PoDocumentFieldKey,
  lineIndex: number | null,
): string {
  if (key.startsWith("lines.")) {
    if (lineIndex === null) {
      throw new RangeError(`The line key ${key} needs a line index.`);
    }
    if (!Number.isInteger(lineIndex) || lineIndex < 0) {
      throw new RangeError("A line index is a whole number from 0.");
    }
    return `${key}[${String(lineIndex)}]`;
  }
  if (lineIndex !== null) {
    throw new RangeError(`The key ${key} has no line index.`);
  }
  return key;
}

/** How a printed value is read into a stored one. */
export const DOCUMENT_VALUE_KINDS = [
  "text",
  "address",
  "date",
  "money",
  "quantity",
  "currency",
] as const;
export type DocumentValueKind = (typeof DOCUMENT_VALUE_KINDS)[number];

/** Shared so that step 6's validators and step 7's editor read the same kinds. */
export const PO_DOCUMENT_FIELD_KINDS = {
  customerName: "text",
  customerNumber: "text",
  poNumber: "text",
  poDate: "date",
  requiredDate: "date",
  currency: "currency",
  incoterms: "text",
  paymentTerms: "text",
  billTo: "address",
  shipTo: "address",
  buyerContact: "text",
  "lines.partNumber": "text",
  "lines.description": "text",
  "lines.quantity": "quantity",
  "lines.unitPrice": "money",
  "lines.amount": "money",
  subtotal: "money",
  tax: "money",
  freight: "money",
  total: "money",
} as const satisfies Readonly<Record<PoDocumentFieldKey, DocumentValueKind>>;

/** A PO without one of these cannot be used. It also needs at least one line. */
export const PO_DOCUMENT_REQUIRED_KEYS = [
  "customerName",
  "poNumber",
  "poDate",
  "currency",
  "lines.partNumber",
  "lines.quantity",
  "lines.unitPrice",
] as const satisfies readonly PoDocumentFieldKey[];

/** How sure the reader says it is: a word, never a number a model made up. */
export const DOCUMENT_FIELD_CERTAINTIES = [
  "clear",
  "probable",
  "unsure",
] as const;
export type DocumentFieldCertainty =
  (typeof DOCUMENT_FIELD_CERTAINTIES)[number];

/** What the server found when it looked for a cited value on the page. */
export const DOCUMENT_EVIDENCE_OUTCOMES = [
  "exact",
  "normalised",
  "relocated",
  "close",
  "absent",
  "not_printed",
] as const;
export type DocumentEvidenceOutcome =
  (typeof DOCUMENT_EVIDENCE_OUTCOMES)[number];

/** Why a field has the confidence it has, from the lowest cap up, then the note, then the positives. */
export const DOCUMENT_FIELD_REASONS = [
  "required_missing",
  "not_found_on_page",
  "hidden_text",
  "instruction_text",
  "line_unsure",
  "date_ambiguous",
  "number_ambiguous",
  "bad_format",
  "customer_is_supplier",
  "reader_unsure",
  "line_does_not_multiply",
  "line_rows_differ",
  "total_does_not_add_up",
  "due_does_not_add_up",
  "same_text_in_two_lines",
  "line_faint",
  "close_match",
  "reader_probable",
  "found_elsewhere",
  "currency_from_symbol",
  "line_not_checked",
  "total_not_checked",
  "due_not_checked",
  "document_hidden_text",
  "document_instruction_text",
  "text_read_by_model",
  "matched_ignoring_spacing",
  "ids_dropped",
  "found_where_pointed",
  "format_checked",
  "line_adds_up",
  "total_adds_up",
] as const;
export type DocumentFieldReason = (typeof DOCUMENT_FIELD_REASONS)[number];

/** Fixed words only: free text from a model is another way in. */
export const PO_DOCUMENT_MODEL_WARNINGS = [
  "not_a_po",
  "more_than_one_currency",
  "lines_continue_on_another_page",
  "too_many_lines",
  "other",
] as const;
export type PoDocumentModelWarning =
  (typeof PO_DOCUMENT_MODEL_WARNINGS)[number];

export const DOCUMENT_EXTRACTION_WARNINGS = [
  ...PO_DOCUMENT_MODEL_WARNINGS,
  "instruction_like_text",
  "lines_do_not_add_up",
] as const;
export type DocumentExtractionWarning =
  (typeof DOCUMENT_EXTRACTION_WARNINGS)[number];

/** A document past any of these is refused whole, never cut. */
export const DOCUMENT_EXTRACTION_LIMITS = {
  maxPages: 6,
  maxCharacters: 60_000,
  maxLines: 40,
} as const;

// ---- The fields of a PI, an invoice and a packing list (A-2, ADR 0096) ----------------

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
];

export const PI_DOCUMENT_HEADER_KEYS = [
  "piNumber",
  "piDate",
  "validUntil",
  "poNumber",
  "customerName",
  "billTo",
  "shipTo",
  "incoterms",
  "paymentTerms",
  "currency",
] as const;
export const PI_DOCUMENT_LINE_KEYS = PO_DOCUMENT_LINE_KEYS;
export const PI_DOCUMENT_TOTAL_KEYS = [
  "subtotal",
  "tax",
  "freight",
  "total",
  "amountDue",
  "balanceDue",
] as const;

export const INVOICE_DOCUMENT_HEADER_KEYS = [
  "invoiceNumber",
  "invoiceDate",
  "dueDate",
  "poNumber",
  "customerName",
  "billTo",
  "shipTo",
  "incoterms",
  "paymentTerms",
  "currency",
] as const;
export const INVOICE_DOCUMENT_LINE_KEYS = PO_DOCUMENT_LINE_KEYS;
export const INVOICE_DOCUMENT_TOTAL_KEYS = PO_DOCUMENT_TOTAL_KEYS;

export const PACKING_LIST_DOCUMENT_HEADER_KEYS = [
  "packingListNumber",
  "packingListDate",
  "poNumber",
  "customerName",
  "shipTo",
] as const;
export const PACKING_LIST_DOCUMENT_LINE_KEYS = [
  "partNumber",
  "description",
  "quantity",
] as const;
export const PACKING_LIST_DOCUMENT_TOTAL_KEYS = ["totalQuantity"] as const;

/** The 20 keys of the PO and the 11 that only another type has, written out so `z.enum` sees literals. */
export const DOCUMENT_FIELD_KEYS = [
  ...PO_DOCUMENT_FIELD_KEYS,
  "piNumber",
  "piDate",
  "validUntil",
  "invoiceNumber",
  "invoiceDate",
  "dueDate",
  "packingListNumber",
  "packingListDate",
  "amountDue",
  "balanceDue",
  "totalQuantity",
] as const;
export const documentFieldKeySchema = z.enum([
  "customerName",
  "customerNumber",
  "poNumber",
  "poDate",
  "requiredDate",
  "currency",
  "incoterms",
  "paymentTerms",
  "billTo",
  "shipTo",
  "buyerContact",
  "lines.partNumber",
  "lines.description",
  "lines.quantity",
  "lines.unitPrice",
  "lines.amount",
  "subtotal",
  "tax",
  "freight",
  "total",
  "piNumber",
  "piDate",
  "validUntil",
  "invoiceNumber",
  "invoiceDate",
  "dueDate",
  "packingListNumber",
  "packingListDate",
  "amountDue",
  "balanceDue",
  "totalQuantity",
]);
export type DocumentFieldKey = z.infer<typeof documentFieldKeySchema>;

/** One name for one meaning: the shared keys keep the PO's kinds. */
export const DOCUMENT_FIELD_KINDS = {
  ...PO_DOCUMENT_FIELD_KINDS,
  piNumber: "text",
  piDate: "date",
  validUntil: "date",
  invoiceNumber: "text",
  invoiceDate: "date",
  dueDate: "date",
  packingListNumber: "text",
  packingListDate: "date",
  amountDue: "money",
  balanceDue: "money",
  totalQuantity: "quantity",
} as const satisfies Readonly<Record<DocumentFieldKey, DocumentValueKind>>;

/** The warnings a model may give, from the fixed words. A set holds the ones that can apply to its type. */
export const PI_DOCUMENT_MODEL_WARNINGS = [
  "more_than_one_currency",
  "lines_continue_on_another_page",
  "too_many_lines",
  "other",
] as const satisfies readonly DocumentExtractionWarning[];
export const PACKING_LIST_DOCUMENT_MODEL_WARNINGS = [
  "lines_continue_on_another_page",
  "too_many_lines",
  "other",
] as const satisfies readonly DocumentExtractionWarning[];

/** What a reader of one type needs to know about its set. */
export interface DocumentFieldSet {
  readonly type: ReadableDocumentType;
  readonly headerKeys: readonly DocumentFieldKey[];
  /** The line keys as the model's answer names them, with no "lines." prefix. */
  readonly lineKeys: readonly string[];
  readonly totalKeys: readonly DocumentFieldKey[];
  /** Every key of the set, in the order header, lines, totals. */
  readonly keys: readonly DocumentFieldKey[];
  /** A document of the type cannot be used without these. It also needs a line. */
  readonly requiredKeys: readonly DocumentFieldKey[];
  /** With no line left, what the first line would have needed. */
  readonly neededLineKeys: readonly DocumentFieldKey[];
  readonly modelWarnings: readonly DocumentExtractionWarning[];
  readonly maxLines: number;
}

const prefixed = (keys: readonly string[]): readonly DocumentFieldKey[] =>
  keys.map((key) => documentFieldKeySchema.parse(`lines.${key}`));

const setOf = (
  type: ReadableDocumentType,
  parts: {
    readonly headerKeys: readonly DocumentFieldKey[];
    readonly lineKeys: readonly string[];
    readonly totalKeys: readonly DocumentFieldKey[];
    readonly requiredKeys: readonly DocumentFieldKey[];
    readonly neededLineKeys: readonly DocumentFieldKey[];
    readonly modelWarnings: readonly DocumentExtractionWarning[];
    readonly maxLines: number;
  },
): DocumentFieldSet => ({
  type,
  ...parts,
  keys: [...parts.headerKeys, ...prefixed(parts.lineKeys), ...parts.totalKeys],
});

const PRICED_LINE_NEEDS = [
  "lines.partNumber",
  "lines.quantity",
  "lines.unitPrice",
] as const;

/** One entry for each readable type. The PO's entry is today's lists, unchanged. */
export const DOCUMENT_FIELD_SETS = {
  CUSTOMER_PO: setOf("CUSTOMER_PO", {
    headerKeys: PO_DOCUMENT_HEADER_KEYS,
    lineKeys: PO_DOCUMENT_LINE_KEYS,
    totalKeys: PO_DOCUMENT_TOTAL_KEYS,
    requiredKeys: PO_DOCUMENT_REQUIRED_KEYS,
    neededLineKeys: PRICED_LINE_NEEDS,
    modelWarnings: PO_DOCUMENT_MODEL_WARNINGS,
    maxLines: DOCUMENT_EXTRACTION_LIMITS.maxLines,
  }),
  PROFORMA_INVOICE: setOf("PROFORMA_INVOICE", {
    headerKeys: PI_DOCUMENT_HEADER_KEYS,
    lineKeys: PI_DOCUMENT_LINE_KEYS,
    totalKeys: PI_DOCUMENT_TOTAL_KEYS,
    requiredKeys: [
      "piNumber",
      "poNumber",
      "customerName",
      "currency",
      "lines.partNumber",
      "lines.quantity",
      "lines.unitPrice",
      "total",
    ],
    neededLineKeys: PRICED_LINE_NEEDS,
    modelWarnings: PI_DOCUMENT_MODEL_WARNINGS,
    maxLines: 30,
  }),
  SALES_INVOICE: setOf("SALES_INVOICE", {
    headerKeys: INVOICE_DOCUMENT_HEADER_KEYS,
    lineKeys: INVOICE_DOCUMENT_LINE_KEYS,
    totalKeys: INVOICE_DOCUMENT_TOTAL_KEYS,
    requiredKeys: [
      "invoiceNumber",
      "poNumber",
      "customerName",
      "currency",
      "lines.partNumber",
      "lines.quantity",
      "lines.unitPrice",
      "total",
    ],
    neededLineKeys: PRICED_LINE_NEEDS,
    modelWarnings: PI_DOCUMENT_MODEL_WARNINGS,
    maxLines: 30,
  }),
  PACKING_LIST: setOf("PACKING_LIST", {
    headerKeys: PACKING_LIST_DOCUMENT_HEADER_KEYS,
    lineKeys: PACKING_LIST_DOCUMENT_LINE_KEYS,
    totalKeys: PACKING_LIST_DOCUMENT_TOTAL_KEYS,
    requiredKeys: [
      "packingListNumber",
      "poNumber",
      "lines.partNumber",
      "lines.quantity",
    ],
    neededLineKeys: ["lines.partNumber", "lines.quantity"],
    modelWarnings: PACKING_LIST_DOCUMENT_MODEL_WARNINGS,
    maxLines: 40,
  }),
} as const satisfies Readonly<Record<ReadableDocumentType, DocumentFieldSet>>;

/**
 * Keys a person always decides when they are read, even on a clear reading:
 * money a document asks for is never confirmed as read (ADR 0096). The server's
 * and the web's copy of the rule both read this list.
 */
export const DOCUMENT_KEYS_A_PERSON_DECIDES = [
  "amountDue",
  "balanceDue",
] as const satisfies readonly DocumentFieldKey[];

// ---- What the fields route answers (P-18, step 5) -------------------------------

// ---- What a person decided (P-18, step 6) -----------------------------------------

/** Where a field stands with the person: untouched, confirmed as read, or typed over. */
export const DOCUMENT_REVIEW_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "CORRECTED",
] as const;
export const documentReviewStatusSchema = z.enum(DOCUMENT_REVIEW_STATUSES);
export type DocumentReviewStatus = z.infer<typeof documentReviewStatusSchema>;

/**
 * What a person decided about one field. The reader's own answer stays beside
 * it, untouched: `finalValue` is what the person stands behind.
 */
export const documentFieldReviewSchema = z.object({
  status: documentReviewStatusSchema,
  /** Null while PENDING. Else the read value (CONFIRMED) or the typed one (CORRECTED). */
  finalValue: z.string().nullable(),
  reviewedAt: z.iso.datetime().nullable(),
  /** Counted up by every write to this field. A decision names the one it saw. */
  fieldVersion: z.int().min(1),
  /** The reading came from hidden or instruction-like text: it cannot be confirmed, only typed. */
  mustBeTyped: z.boolean(),
  /**
   * Reasons of the first reading that the decided values no longer hold, after
   * the checks of the whole PO ran again. The rest of `reasons` stay as they
   * were read.
   */
  clearedReasons: z.array(z.enum(DOCUMENT_FIELD_REASONS)),
});
export type DocumentFieldReview = z.infer<typeof documentFieldReviewSchema>;

/**
 * One field found on a document, as the page shows it. Named "found" because
 * `DocumentField` and `documentFieldSchema` belong to the workflow's document
 * config. The value is what the rules read from the page's own text: never
 * what a model said it was.
 */
export const documentFoundFieldSchema = z.object({
  /** "poNumber", or "lines.unitPrice[0]". */
  id: z.string(),
  key: poDocumentFieldKeySchema,
  group: z.enum(DOCUMENT_FIELD_GROUPS),
  lineIndex: z.int().min(0).nullable(),
  required: z.boolean(),
  value: z.string().nullable(),
  /** The page's own text of the value. Null when absent or not printed. */
  printed: z.string().nullable(),
  /** The reader's words, only when the value was not found on the page. Never a value. */
  claimed: z.string().nullable(),
  evidence: z.enum(DOCUMENT_EVIDENCE_OUTCOMES),
  segmentIds: z.array(z.string()),
  page: z.int().min(1).nullable(),
  /** [x, y, width, height] as fractions of the page, from its top left corner. */
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable(),
  /** From 0 to 0.98, never 1. */
  confidence: z.number().min(0).lt(1),
  uncertain: z.boolean(),
  /** Why the reader scored it so, from the first reading. A decision never changes these. */
  reasons: z.array(z.enum(DOCUMENT_FIELD_REASONS)),
  review: documentFieldReviewSchema,
});
export type DocumentFoundField = z.infer<typeof documentFoundFieldSchema>;

/** Who read the fields, and when. `model` is the Mock AI's name for a mock reading. */
export const documentFieldsReaderSchema = z.object({
  mock: z.boolean(),
  model: z.string(),
  promptVersion: z.string(),
  readAt: z.iso.datetime(),
});

/** Whether a person marked one line "Not a line". */
export const documentLineStateSchema = z.object({
  lineIndex: z.int().min(0),
  dropped: z.boolean(),
});
export type DocumentLineState = z.infer<typeof documentLineStateSchema>;

/** The fields of one document, in the order a person reviews them. */
/** One line a vision model read from a picture, as the list "Text the AI read" shows it. */
export const documentModelLineSchema = z.object({
  segmentId: z.string().regex(/^s[1-9][0-9]*$/),
  page: z.int().min(1),
  text: z.string(),
  legibility: documentLegibilitySchema,
});
export type DocumentModelLine = z.infer<typeof documentModelLineSchema>;

export const documentModelReadSchema = z.object({
  model: z.string(),
  promptVersion: z.string(),
  /** Lines the model returned that could not be placed on the page, and were left out. */
  linesLeftOut: z.int().min(0),
  lines: z.array(documentModelLineSchema),
});
export type DocumentModelRead = z.infer<typeof documentModelReadSchema>;

export const documentFieldsSchema = z.object({
  documentId: z.uuid(),
  status: documentStatusSchema,
  /** Counted up by every change to the document, its fields and its lines. A document decision names the one it saw. */
  documentVersion: z.int().min(1),
  confirmedAt: z.iso.datetime().nullable(),
  confirmedById: z.uuid().nullable(),
  lineStates: z.array(documentLineStateSchema),
  reader: documentFieldsReaderSchema,
  /** The item lines kept. */
  lines: z.int().min(0),
  warnings: z.array(z.enum(DOCUMENT_EXTRACTION_WARNINGS)),
  fields: z.array(documentFoundFieldSchema),
  /** Set when a vision model read pictures of this document, with every line it read. */
  modelRead: documentModelReadSchema.nullable(),
  /** The type of the document, so the review page decides it against the version it holds. Null for a document read before A-1. */
  classification: documentClassificationSchema.nullable(),
});
export type DocumentFields = z.infer<typeof documentFieldsSchema>;
export const documentFieldsResponseSchema = dataEnvelope(documentFieldsSchema);

/** The path of a document's fields: /api/v1/documents/<id>/fields. */
export function documentFieldsPath(documentId: string): string {
  return apiPath(`/documents/${documentId}/fields`);
}
