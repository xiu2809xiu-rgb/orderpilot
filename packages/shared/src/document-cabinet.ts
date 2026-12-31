import { z } from "zod";
import { classifiedDocumentTypeSchema } from "./document-classification.js";
import { documentKindSchema, documentStateSchema } from "./documents.js";
import { dataEnvelope, pageMetaSchema, pageQuerySchema } from "./envelope.js";
import { maskedFieldSchema } from "./governance/masking.js";
import { roleSchema } from "./roles.js";

// The document cabinet (P-92, ADR 0109 and ADR 0130): the documents a person may
// read, as one list that a search box and a few filters narrow. A row shows what
// was filed about a document. What stands on its pages stays with its own routes.

/** One letter is in nearly every document. The API refuses it, so the page waits for a second one. */
export const DOCUMENT_SEARCH_MIN = 2;

/** The longest company name or PO number a filter takes. */
export const DOCUMENT_FILTER_MAX = 200;

/** How many company names, and how many PO numbers, the filters offer at most. */
export const DOCUMENT_CHOICES_MAX = 200;

/** How many part numbers a row names when the search found it by them. */
export const DOCUMENT_FOUND_PARTS_MAX = 3;

const filterText = z.string().trim().min(1).max(DOCUMENT_FILTER_MAX);

export const documentListQuerySchema = pageQuerySchema.extend({
  /**
   * What the one search box holds. It is looked for in the labels of a document
   * (its file name, company, numbers, type and order) and in its part numbers,
   * never in the text of its pages and never in its amount.
   */
  search: z.string().trim().min(DOCUMENT_SEARCH_MIN).max(100).optional(),
  /** One of the six states; none lists every state. Text in the address bar, never a boolean. */
  state: documentStateSchema.optional(),
  type: classifiedDocumentTypeSchema.optional(),
  /** A company's name as it is filed, whole. Capitals do not count. */
  company: filterText.optional(),
  /** A PO number, whole. Capitals, blanks and marks do not count. */
  poNo: filterText.regex(/[\p{L}\p{N}]/u).optional(),
  /** The date printed on the document, not the day it came in. */
  documentDateFrom: z.iso.date().optional(),
  documentDateTo: z.iso.date().optional(),
  /** The role of the person who stored it. */
  storedBy: roleSchema.optional(),
});
export type DocumentListQuery = z.infer<typeof documentListQuerySchema>;

/**
 * What Spark can narrow a person's documents by (P-97, ADR 0133). They are
 * filters of the list above, so what Spark searched for opens as the same list.
 */
export const documentSearchSchema = documentListQuerySchema.pick({
  search: true,
  type: true,
  state: true,
  documentDateFrom: true,
  documentDateTo: true,
});
export type DocumentSearch = z.infer<typeof documentSearchSchema>;

/** How a document came to its order: the order was made from it, or it was attached to one. */
export const DOCUMENT_ORDER_LINKS = ["MADE_FROM", "ATTACHED"] as const;
export const documentOrderLinkSchema = z.enum(DOCUMENT_ORDER_LINKS);
export type DocumentOrderLink = z.infer<typeof documentOrderLinkSchema>;

/** One row of the cabinet: enough to find a document and to tell it from the next one. */
export const documentListRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** From the stored key the server made at upload. Null only for a kind the upload no longer takes. */
  kind: documentKindSchema.nullable(),
  byteSize: z.int().min(0),
  state: documentStateSchema,
  /** When it came in. */
  createdAt: z.iso.datetime(),
  /** The type a person decided, else the one that was read. Null while it is unread. */
  type: classifiedDocumentTypeSchema.nullable(),
  typeDecided: z.boolean(),
  company: z.string().nullable(),
  /** The customer's number in Business Central, only once a person has confirmed it. A name is never a key. */
  customerNo: z.string().nullable(),
  poNo: z.string().nullable(),
  /** The number of a PI, an invoice or a packing list. A PO's own number is its PO number. */
  documentNo: z.string().nullable(),
  documentDate: z.iso.date().nullable(),
  /** Null when none is filed. A role that may not see prices gets it masked. */
  amount: maskedFieldSchema.nullable(),
  currency: z.string().nullable(),
  /** True once a person stands behind every value of this row that was read. Until then the AI's reading shows. */
  valuesConfirmed: z.boolean(),
  orderNo: z.string().nullable(),
  /** Set exactly when `orderNo` is. */
  orderLink: documentOrderLinkSchema.nullable(),
  /** The role of the person who stored it, a word and never a name. Null when the account is gone. */
  storedBy: roleSchema.nullable(),
  /** The part numbers the search found it by, as they are printed. Empty without a search. */
  foundParts: z.array(z.string()).max(DOCUMENT_FOUND_PARTS_MAX),
});
export type DocumentListRow = z.infer<typeof documentListRowSchema>;

/** Whether the AI alone stands behind what the row says. While it is still reading, the state says enough. */
export function onlyReadByAi(row: DocumentListRow): boolean {
  if (row.state === "confirmed" || row.state === "reading") return false;
  if (row.type === null) return false;
  if (!row.typeDecided) return true;
  const values = [
    row.company,
    row.poNo,
    row.documentNo,
    row.documentDate,
    row.amount,
  ];
  return !row.valuesConfirmed && values.some((value) => value !== null);
}

export const documentListSchema = z.object({
  data: z.array(documentListRowSchema),
  meta: pageMetaSchema.extend({
    /**
     * True when nothing that the filters let through holds what was typed, and
     * these only come close to it. The page has to say so: a PO number that is
     * one digit off is another PO.
     */
    close: z.boolean(),
  }),
});
export type DocumentList = z.infer<typeof documentListSchema>;

/**
 * What the filters can offer: the company names and PO numbers of the documents
 * the person may read, the most recently filed when there are more than
 * `DOCUMENT_CHOICES_MAX`, in the order of the alphabet, and the roles that stored them.
 */
export const documentChoicesSchema = z.object({
  companies: z.array(z.string()),
  poNumbers: z.array(z.string()),
  storedBy: z.array(roleSchema),
});
export type DocumentChoices = z.infer<typeof documentChoicesSchema>;
export const documentChoicesResponseSchema = dataEnvelope(
  documentChoicesSchema,
);
