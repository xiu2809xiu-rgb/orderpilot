import { z } from "zod";
import { apiPath } from "./auth-routes.js";
import {
  classifiedDocumentTypeSchema,
  documentClassificationSchema,
} from "./document-classification.js";
import {
  DOCUMENT_FIELD_REASONS,
  documentFoundFieldSchema,
  DOCUMENT_FIELD_KINDS,
  type DocumentFieldKey,
  type DocumentValueKind,
} from "./document-fields.js";
import { documentStatusSchema } from "./documents.js";
import { dataEnvelope } from "./envelope.js";

// A person's decisions about the fields of a document they uploaded (P-18, step 6,
// ADR 0084). The server has the last word on every value: the page's form uses
// the same schemas, so it can say what is wrong before it asks.

// ---- A typed value, by kind --------------------------------------------------------

/**
 * Why a typed value is refused. The web words each one itself. The first
 * four come from the shape of the text (the schema of its kind below), the last
 * four from reading it like a printed one (ValueNormaliser).
 */
export const DOCUMENT_VALUE_CODES = [
  "blank",
  "too_long",
  "line_break",
  "unseen_character",
  "bad_format",
  /** 03/04/2026 reads two ways: send an ISO date (2026-04-03). */
  "date_ambiguous",
  /** 1,234 reads two ways: send the digits with a point (1234.00). */
  "number_ambiguous",
  /** A bare "$" is many currencies: send a three-letter code (USD). */
  "currency_ambiguous",
] as const;
export type DocumentValueCode = (typeof DOCUMENT_VALUE_CODES)[number];

/** The most characters (code points) a typed value may have, by kind. */
export const DOCUMENT_VALUE_MAX_LENGTH: Readonly<
  Record<DocumentValueKind, number>
> = {
  text: 300,
  address: 400,
  date: 40,
  money: 40,
  quantity: 40,
  currency: 40,
};

/** A body longer than this is refused before the kind is known: the generic 400, never an echo. */
const BODY_VALUE_MAX = 2000;

const LINE_BREAKS = /[\n\r\v\f\u0085\u2028\u2029]/u;
// The characters a person cannot see (control, format, default-ignorable: zero
// width, bidirectional and tag characters), and the blank Braille pattern.
// A tab and a line feed are white space, and are judged by their own rules.
const UNSEEN =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u;

/**
 * The shape of a typed value of one kind: not blank, not too long, no line
 * break unless the kind is an address, and no character a person cannot see.
 * Refused, never cleaned: what was typed is what is judged. Only the first
 * problem is reported, and its message is the code.
 */
function shapeOf(kind: DocumentValueKind): z.ZodString {
  return z.string().superRefine((value, ctx) => {
    const refuse = (code: DocumentValueCode): void => {
      ctx.addIssue({ code: "custom", message: code });
    };
    if (Array.from(value).length > DOCUMENT_VALUE_MAX_LENGTH[kind]) {
      refuse("too_long");
      return;
    }
    // An address is several lines, and a Windows line end is one of them: any other break is refused.
    const judged = kind === "address" ? value.replace(/\r?\n/g, " ") : value;
    if (LINE_BREAKS.test(judged)) {
      refuse("line_break");
      return;
    }
    if (UNSEEN.test(judged.replace(/\t/g, " "))) {
      refuse("unseen_character");
      return;
    }
    if (judged.trim() === "") {
      refuse("blank");
      return;
    }
  });
}

/** One schema for each kind of PO field. The server applies it, then reads the value by rule. */
export const documentValueSchemas = {
  text: shapeOf("text"),
  address: shapeOf("address"),
  date: shapeOf("date"),
  money: shapeOf("money"),
  quantity: shapeOf("quantity"),
  currency: shapeOf("currency"),
} as const satisfies Readonly<Record<DocumentValueKind, z.ZodString>>;

/** The schema for a field's key, from the kinds the extraction rules already name. */
export function documentValueSchemaFor(key: DocumentFieldKey): z.ZodString {
  return documentValueSchemas[DOCUMENT_FIELD_KINDS[key]];
}

/** The code a failed typed value carries: the message of the first issue. */
export function documentValueCodeOf(error: z.ZodError): DocumentValueCode {
  const parsed = z
    .enum(DOCUMENT_VALUE_CODES)
    .safeParse(error.issues[0]?.message);
  return parsed.success ? parsed.data : "bad_format";
}

// ---- Why a decision is refused -------------------------------------------------------

/**
 * Every code a refused decision carries in `details[].message`. The first group
 * is 400 (the value, or the action on this field); the second is 409 (the
 * state of the document or the version).
 */
export const DOCUMENT_REVIEW_REFUSALS = [
  ...DOCUMENT_VALUE_CODES,
  /** Hidden or instruction-like text cannot be confirmed, only typed. */
  "must_be_typed",
  /** A type read from hidden or instruction-like text cannot be confirmed: choose the type you see (A-1). */
  "must_be_chosen",
  /** There is no value to confirm: type one. */
  "nothing_to_confirm",
  /** The typed value is the hidden or instruction-like text itself. */
  "same_as_hidden_text",
  /** Business Central has no vendor of this number (#633). */
  "vendor_not_found",
  /** "Our own" for a paper that is made out to Spectra and asks for somebody else to be paid (#633). */
  "made_out_to_us",
  /** "Not on the paper" for a bank detail the page prints (#633). */
  "detail_printed",
  /** "As printed" for a bank detail that cannot be taken from the page: type it (#633). */
  "detail_not_read",
  /** The field, line or document changed since it was loaded. Nothing was written. */
  "stale",
  /** The document is not waiting for review. */
  "not_in_review",
  /** Fields are still undecided: their ids are the `path` of each detail. */
  "fields_left",
  /** The document says it is not a PO, or holds more than one currency. */
  "warning_blocks_confirm",
  /** The same file was sent again meanwhile, and holds the place. */
  "already_stored",
  /** The type of the document is still a draft: decide it first (A-1). */
  "type_left",
  /** The document was read before its type was (A-1): there is nothing to decide. */
  "not_classified",
  /** A decided readable type whose fields were not read as it cannot be confirmed (A-2). */
  "not_read_as_type",
  /** An order was made from the document: it stays closed until that order is voided (P-55). */
  "order_made",
  /** Nobody has said yet who a proforma invoice asks to be paid (#633). */
  "payee_left",
  /** The document is of a type that asks nobody to be paid, or its type is not decided (#633). */
  "payee_not_asked",
] as const;
export type DocumentReviewRefusal = (typeof DOCUMENT_REVIEW_REFUSALS)[number];

/** The document warnings that stop Confirm the document. The others are shown and do not block. */
export const DOCUMENT_BLOCKING_WARNINGS = [
  "not_a_po",
  "more_than_one_currency",
] as const;

// ---- What a decision sends -------------------------------------------------------------

const version = z.int().min(1).max(2_147_483_647);

/** `PUT /documents/:id/fields/:fieldId/review`. Each decision is idempotent per `fieldVersion`. */
export const documentFieldDecisionBodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm"), fieldVersion: version }),
  z.object({
    action: z.literal("correct"),
    fieldVersion: version,
    value: z.string().max(BODY_VALUE_MAX, { error: "too_long" }),
  }),
  z.object({ action: z.literal("reopen"), fieldVersion: version }),
]);
export type DocumentFieldDecisionBody = z.infer<
  typeof documentFieldDecisionBodySchema
>;

/** `PUT /documents/:id/lines/:lineIndex/review`. */
export const documentLineDecisionBodySchema = z.object({
  action: z.enum(["drop", "restore"]),
  documentVersion: version,
});
export type DocumentLineDecisionBody = z.infer<
  typeof documentLineDecisionBodySchema
>;

/**
 * `PUT /documents/:id/type` (A-1, ADR 0095). `confirm` takes the reader's type
 * as it stands; `change` chooses one of the seven, the reader's own included.
 * Both name the version of the document they saw.
 */
export const documentTypeDecisionBodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("confirm"), documentVersion: version }),
  z.object({
    action: z.literal("change"),
    type: classifiedDocumentTypeSchema,
    documentVersion: version,
  }),
]);
export type DocumentTypeDecisionBody = z.infer<
  typeof documentTypeDecisionBodySchema
>;

/** `POST /documents/:id/confirm` and `POST /documents/:id/reopen`. */
export const documentDecisionBodySchema = z.object({
  documentVersion: version,
});
export type DocumentDecisionBody = z.infer<typeof documentDecisionBodySchema>;

// ---- What a decision answers --------------------------------------------------------------

/** Reasons the decided values cleared on one field, after the checks of the whole PO ran again. */
export const documentClearedSchema = z.object({
  fieldId: z.string(),
  reasons: z.array(z.enum(DOCUMENT_FIELD_REASONS)).min(1),
});
export type DocumentCleared = z.infer<typeof documentClearedSchema>;

/** A field after a decision, with the document's version and what the decision cleared on any field. */
export const documentFieldDecisionSchema = z.object({
  field: documentFoundFieldSchema,
  documentVersion: z.int().min(1),
  cleared: z.array(documentClearedSchema),
});
export type DocumentFieldDecision = z.infer<typeof documentFieldDecisionSchema>;
export const documentFieldDecisionResponseSchema = dataEnvelope(
  documentFieldDecisionSchema,
);

export const documentLineDecisionSchema = z.object({
  lineIndex: z.int().min(0),
  dropped: z.boolean(),
  documentVersion: z.int().min(1),
  cleared: z.array(documentClearedSchema),
});
export type DocumentLineDecision = z.infer<typeof documentLineDecisionSchema>;
export const documentLineDecisionResponseSchema = dataEnvelope(
  documentLineDecisionSchema,
);

/** The document after Confirm or Reopen. */
export const documentConfirmationSchema = z.object({
  documentId: z.uuid(),
  status: documentStatusSchema,
  documentVersion: z.int().min(1),
  confirmedAt: z.iso.datetime().nullable(),
  confirmedById: z.uuid().nullable(),
  /** How many clear fields this call confirmed as read. 0 for a repeat and for Reopen. */
  confirmedAsRead: z.int().min(0),
});
export type DocumentConfirmation = z.infer<typeof documentConfirmationSchema>;
export const documentConfirmationResponseSchema = dataEnvelope(
  documentConfirmationSchema,
);

/** The document after a decision about its type. */
export const documentTypeDecisionSchema = z.object({
  documentId: z.uuid(),
  status: documentStatusSchema,
  documentVersion: z.int().min(1),
  classification: documentClassificationSchema,
  /** True when this decision started reading the fields of a customer PO. */
  fieldsStarted: z.boolean(),
});
export type DocumentTypeDecision = z.infer<typeof documentTypeDecisionSchema>;
export const documentTypeDecisionResponseSchema = dataEnvelope(
  documentTypeDecisionSchema,
);

// ---- Paths ------------------------------------------------------------------------------

/** /api/v1/documents/<id>/fields/<fieldId>/review, the field id as it is: "lines.unitPrice[0]" is encoded. */
export function documentFieldReviewPath(
  documentId: string,
  fieldId: string,
): string {
  return apiPath(
    `/documents/${documentId}/fields/${encodeURIComponent(fieldId)}/review`,
  );
}

export function documentLineReviewPath(
  documentId: string,
  lineIndex: number,
): string {
  return apiPath(`/documents/${documentId}/lines/${String(lineIndex)}/review`);
}

export function documentConfirmPath(documentId: string): string {
  return apiPath(`/documents/${documentId}/confirm`);
}

export function documentReopenPath(documentId: string): string {
  return apiPath(`/documents/${documentId}/reopen`);
}

export function documentTypePath(documentId: string): string {
  return apiPath(`/documents/${documentId}/type`);
}
