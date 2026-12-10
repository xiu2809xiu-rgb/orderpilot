import { z } from "zod";
import { apiPath } from "./auth-routes.js";
import { dataEnvelope } from "./envelope.js";

// A person's own document, uploaded to the API and stored (P-18, step 1,
// ADR 0075). Nothing reads it yet: this step keeps the bytes, a record of who
// sent them and what the person stated about them, and answers "stored".

export const DOCUMENT_LIMITS = {
  /** The largest body the upload route reads, counted as the bytes arrive. */
  maxBytes: 10 * 1_048_576,
  /** Under this a body cannot be a PDF with a page: it is called empty. */
  minBytes: 100,
  /** Characters of the display name kept. */
  fileNameMax: 120,
  /** Hex characters of the SHA-256 shown to a person as a fingerprint. */
  fingerprintLength: 12,
} as const;

/** The request headers of the upload, besides the content type. */
export const DOCUMENT_HEADERS = {
  /** The display name, percent-encoded by the browser. */
  fileName: "X-File-Name",
  /** "true", or absent: the person states the file is synthetic demo data. */
  syntheticAttested: "X-Synthetic-Attested",
} as const;

/**
 * A document's place in its life. Only UPLOADED is used in this step: the
 * others are named now so that adding them later costs no migration.
 */
export const DOCUMENT_STATUSES = [
  "UPLOADED",
  "READING",
  "CLASSIFYING",
  "EXTRACTING",
  "NEEDS_REVIEW",
  "CONFIRMED",
  "FAILED",
  "REFUSED",
  "BLOCKED_BY_POLICY",
  "UNSUPPORTED",
] as const;
export const documentStatusSchema = z.enum(DOCUMENT_STATUSES);
export type DocumentStatus = z.infer<typeof documentStatusSchema>;

/**
 * The statuses of a document that is still being worked on. The same file
 * sent again returns such a document, and the database holds that rule as a
 * partial unique index over exactly these values (the migration says so).
 */
export const DOCUMENT_UNFINISHED_STATUSES = [
  "UPLOADED",
  "READING",
  "CLASSIFYING",
  "EXTRACTING",
  "NEEDS_REVIEW",
] as const satisfies readonly DocumentStatus[];

export function isUnfinishedDocument(status: DocumentStatus): boolean {
  return (DOCUMENT_UNFINISHED_STATUSES as readonly string[]).includes(status);
}

/**
 * Why an upload was refused. Sent as `details[0].message` of the one error
 * envelope, with `path: "document"`, so the web words each in its own English.
 * `too_large` is never sent: a 413 carries no details, and the web derives it
 * from the status. It is the code the audit row holds.
 */
export const DOCUMENT_REFUSALS = [
  "wrong_type",
  "too_large",
  "empty",
  "not_pdf",
  "cut_off",
  "interrupted",
  "active_content",
  "encrypted",
  "rate_limited",
] as const;
export const documentRefusalSchema = z.enum(DOCUMENT_REFUSALS);
export type DocumentRefusal = z.infer<typeof documentRefusalSchema>;

/** A document as its owner sees it. Never the bytes, never the whole hash. */
export const documentViewSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  byteSize: z.int().min(0),
  /** The first characters of the SHA-256, to tell two files apart on a screen. */
  fingerprint: z.string(),
  status: documentStatusSchema,
  /** The person stated the file is synthetic demo data. Recorded; nothing decides on it yet. */
  attested: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type DocumentView = z.infer<typeof documentViewSchema>;
export const documentViewResponseSchema = dataEnvelope(documentViewSchema);

/** The answer to an upload: the document, and whether it was already there. */
export const documentUploadSchema = documentViewSchema.extend({
  duplicate: z.boolean(),
});
export type DocumentUpload = z.infer<typeof documentUploadSchema>;
export const documentUploadResponseSchema = dataEnvelope(documentUploadSchema);

/** The path of one document, such as /api/v1/documents/<id>. */
export function documentPath(documentId: string): string {
  return apiPath(`/documents/${documentId}`);
}

/** What the web needs to call the upload, which is not generated (the body is raw bytes). */
export const documentRoutes = {
  upload: {
    method: "POST",
    path: "/documents",
    csrf: true,
    /** Null: the body is the raw file, not JSON. */
    request: null,
    response: documentUploadResponseSchema,
    rawContentType: "application/pdf",
  },
} as const;
