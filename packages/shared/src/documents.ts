import { z } from "zod";
import { apiPath } from "./auth-routes.js";
import {
  documentClassificationSchema,
  readableDocumentTypeSchema,
} from "./document-classification.js";
import { dataEnvelope, pageEnvelope, pageQuerySchema } from "./envelope.js";

// A person's own document, uploaded to the API and stored (P-18, step 1,
// ADR 0075), then read for its text and the position of every piece (step 2,
// ADR 0076). Its fields job then reads what kind of document it is, and the
// fields of a customer PO (A-1, ADR 0095); a person decides on both.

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

/**
 * The kinds of file the upload takes (CLAUDE.md, section 5; ADR 0082). A row
 * is the media type the caller must send, the extensions a display name may
 * carry (the first is the storage key's), and the default size limit, which
 * the API's configuration may change. The page reads the same table, so what
 * it offers and what the server takes cannot drift.
 */
export const DOCUMENT_KINDS = {
  pdf: {
    mediaType: "application/pdf",
    extensions: ["pdf"],
    defaultMaxBytes: 10 * 1_048_576,
  },
  png: {
    mediaType: "image/png",
    extensions: ["png"],
    defaultMaxBytes: 8 * 1_048_576,
  },
  jpeg: {
    mediaType: "image/jpeg",
    extensions: ["jpg", "jpeg"],
    defaultMaxBytes: 8 * 1_048_576,
  },
  xlsx: {
    mediaType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extensions: ["xlsx"],
    defaultMaxBytes: 5 * 1_048_576,
  },
  csv: {
    mediaType: "text/csv",
    extensions: ["csv"],
    defaultMaxBytes: 2 * 1_048_576,
  },
} as const;
export type DocumentKind = keyof typeof DOCUMENT_KINDS;

/** The kind whose media type this is, matched exactly, or undefined. */
export function documentKindOf(mediaType: string): DocumentKind | undefined {
  return (Object.keys(DOCUMENT_KINDS) as DocumentKind[]).find(
    (kind) => DOCUMENT_KINDS[kind].mediaType === mediaType,
  );
}

/** The request headers of the upload, besides the content type. */
export const DOCUMENT_HEADERS = {
  /** The display name, percent-encoded by the browser. */
  fileName: "X-File-Name",
  /** "true", or absent: the person states the file is synthetic demo data. */
  syntheticAttested: "X-Synthetic-Attested",
} as const;

/**
 * A document's place in its life. Reading the text uses UPLOADED, READING,
 * UNSUPPORTED, REFUSED and FAILED, and reading its fields adds EXTRACTING,
 * NEEDS_REVIEW and BLOCKED_BY_POLICY. READ stays: documents read before the
 * fields step rest there, and nothing moves a document to it any more (it is
 * outside the unique index, so a document resting on it could be sent again).
 * CLASSIFYING is named already so that adding it later costs no migration:
 * nothing moves a document to it, because the fields job reads the type inside
 * its own run (A-1, ADR 0095). A person confirms a document from NEEDS_REVIEW
 * to CONFIRMED (ADR 0084).
 */
export const DOCUMENT_STATUSES = [
  "UPLOADED",
  "READING",
  "READ",
  "CLASSIFYING",
  "EXTRACTING",
  "NEEDS_REVIEW",
  "CONFIRMED",
  "FAILED",
  "REFUSED",
  "BLOCKED_BY_POLICY",
  "UNSUPPORTED",
  /** Deleted by a person or by retention (ADR 0090): no file, no text, no fields. */
  "DELETED",
] as const;
export const documentStatusSchema = z.enum(DOCUMENT_STATUSES);
export type DocumentStatus = z.infer<typeof documentStatusSchema>;

/**
 * The statuses of a document that is still being worked on. The same file
 * sent again returns such a document, and the database holds that rule as a
 * partial unique index over exactly these values (the migration says so).
 * READ, UNSUPPORTED, REFUSED, BLOCKED_BY_POLICY and FAILED are finished: the
 * same file sent again makes a new document. NEEDS_REVIEW is not: the same file
 * sent again returns the document with its fields.
 */
export const DOCUMENT_UNFINISHED_STATUSES = [
  "UPLOADED",
  "READING",
  "CLASSIFYING",
  "EXTRACTING",
  "NEEDS_REVIEW",
] as const satisfies readonly DocumentStatus[];

/**
 * What a page polls on: a document in one of these is still moving by itself.
 * NEEDS_REVIEW is unfinished (a person has to act) but nothing is moving, so
 * it is not here.
 */
export const DOCUMENT_WORKING_STATUSES = [
  "UPLOADED",
  "READING",
  "CLASSIFYING",
  "EXTRACTING",
] as const satisfies readonly DocumentStatus[];

export function isWorkingDocument(status: DocumentStatus): boolean {
  return (DOCUMENT_WORKING_STATUSES as readonly string[]).includes(status);
}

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
  "not_png",
  "not_jpeg",
  "not_xlsx",
  "not_csv",
  /** A workbook that declares far more than it should unpack to, or an archive inside it. */
  "zip_bomb",
  /** A workbook with macros or embedded objects. */
  "macro",
  /** A CSV cell that starts like a formula, and would run if the file were opened in Excel. */
  "formula_in_csv",
] as const;
export const documentRefusalSchema = z.enum(DOCUMENT_REFUSALS);
export type DocumentRefusal = z.infer<typeof documentRefusalSchema>;

/**
 * Why a stored document was not read, or read no further. Said with the status:
 * REFUSED holds one of the first group, UNSUPPORTED one of the second, FAILED
 * one of the third. The web words each code itself.
 */
export const DOCUMENT_REFUSED_REASONS = [
  /** A script, an action, an attachment or a form that runs. Found by parsing, not by name alone. */
  "active_content",
  "encrypted",
  "too_many_pages",
  "too_much_text",
  /** A small stream that unpacks to far more than any page needs. */
  "too_large_unpacked",
  /** Not a PDF pdf.js can open, though it has the header and the trailer. */
  "unreadable",
  /** A picture over the pixel or byte cap, or whose header lies about its size (ADR 0085). */
  "image_too_large",
] as const;
export const DOCUMENT_UNSUPPORTED_REASONS = [
  /** No text layer: a scan. Stored, not read in this version. */
  "no_text_layer",
  /** The uploader did not state the file is synthetic demo data. Stored, never opened. */
  "not_attested",
  /** A photo or a scan: its text needs a vision model. Stored, not read in this version. */
  "needs_vision",
  /** A spreadsheet or CSV with no cell that holds text. */
  "no_cells",
  /** More pages or characters than a model is shown. Never cut: a cut PO would be read as a whole one. */
  "too_long",
  /** More item lines than the fields of a PO hold. */
  "too_many_lines",
  /** More scan pages than a vision model is shown. Never cut (ADR 0085). */
  "scan_too_long",
  /** A page the model saw, with no line it could read, or mostly lines it was unsure of. */
  "nothing_legible",
] as const;
/** BLOCKED_BY_POLICY holds one of these: the data rule refused to send the text to the reader. */
export const DOCUMENT_BLOCKED_REASONS = ["ai_not_allowed"] as const;
export const DOCUMENT_FAILED_REASONS = [
  "timed_out",
  "crashed",
  "bad_output",
  "reader_error",
  "storage_error",
  /** The AI could not be reached or refused to answer. Trying again may help. */
  "ai_unavailable",
  "ai_timed_out",
  /** The provider refused the key (401 or 403). Trying again helps only after the key is put right. */
  "ai_key_refused",
  /** The AI answered, but not in the shape asked for, even after asking again. */
  "ai_bad_answer",
  /** The daily call or cost limit on the real AI provider was reached. Trying again helps tomorrow, or after a raise. */
  "ai_daily_limit",
  /** Something of ours failed after the AI call began. */
  "fields_error",
] as const;
/**
 * Every code, from four lists. A code left out of the spread reads back as no
 * reason at all, silently, so a test holds that each code is in one list only.
 */
export const DOCUMENT_REASON_CODES = [
  ...DOCUMENT_REFUSED_REASONS,
  ...DOCUMENT_UNSUPPORTED_REASONS,
  ...DOCUMENT_BLOCKED_REASONS,
  ...DOCUMENT_FAILED_REASONS,
] as const;
export const documentReasonSchema = z.enum(DOCUMENT_REASON_CODES);
export type DocumentReason = z.infer<typeof documentReasonSchema>;

/** A failed document may be read again this many times, by its uploader. */
export const DOCUMENT_RETRIES_MAX = 3;

/** The steps a document goes through, as the server reports them. */
export const DOCUMENT_STEP_KEYS = ["stored", "read", "type", "fields"] as const;
export const DOCUMENT_STEP_STATES = [
  "done",
  "active",
  "waiting",
  /** The step ended without a result: refused, not read, or failed. */
  "stopped",
] as const;
export const documentStepSchema = z.object({
  key: z.enum(DOCUMENT_STEP_KEYS),
  state: z.enum(DOCUMENT_STEP_STATES),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
});
export type DocumentStep = z.infer<typeof documentStepSchema>;

/** What reading found, counted. Never the text. */
export const documentCountsSchema = z.object({
  pages: z.int().min(0),
  segments: z.int().min(0),
  characters: z.int().min(0),
  /** Segments marked as text a person may not be able to see. */
  hidden: z.int().min(0),
});
export type DocumentCounts = z.infer<typeof documentCountsSchema>;

/** How far a vision model has come through the pictures of a document. */
export const documentVisionSchema = z.object({
  pagesRead: z.int().min(0),
  pagesTotal: z.int().min(1),
});
export type DocumentVision = z.infer<typeof documentVisionSchema>;

/** A document as its owner sees it. Never the bytes, never the whole hash. */
export const documentViewSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  byteSize: z.int().min(0),
  /** The first characters of the SHA-256, to tell two files apart on a screen. */
  fingerprint: z.string(),
  status: documentStatusSchema,
  /** The person stated the file is synthetic demo data. Only such a file is read in step 2. */
  attested: z.boolean(),
  createdAt: z.iso.datetime(),
  /** Why it was refused, not read or failed. Null while it is stored, being read, or read. */
  reasonCode: documentReasonSchema.nullable(),
  /** The trace id of the run that ended it, for a person to quote. Null until a run has ended. */
  traceId: z.string().nullable(),
  /** True once the stored copy of a refused document has been deleted. False while it waits for the sweep to retry, and for a document whose copy is kept. */
  objectDeleted: z.boolean(),
  steps: z.array(documentStepSchema),
  /** Set once the document is read. */
  counts: documentCountsSchema.nullable(),
  /** True for a failed document whose uploader may still start a new run. */
  canRetry: z.boolean(),
  /** Set while, or after, a vision model reads pictures. Never the text. */
  vision: documentVisionSchema.nullable(),
  /** Counted up by every change to the document. A decision about its type names the one it saw. */
  documentVersion: z.int().min(1),
  /** What the reader found the document to be, and what a person decided. Null for a document read before A-1, and until the type is read. */
  classification: documentClassificationSchema.nullable(),
  /** True once the fields of a document are stored, whatever type is decided after. */
  fieldsRead: z.boolean(),
  /** The type whose reader read the stored fields. Null while none are stored. */
  fieldsReadAs: readableDocumentTypeSchema.nullable(),
  /** The order made from this document, once there is one. It closes Reopen. */
  orderNo: z.string().nullable(),
});
export type DocumentView = z.infer<typeof documentViewSchema>;
export const documentViewResponseSchema = dataEnvelope(documentViewSchema);

/**
 * The six states a person sees a document in (#524, ADR 0094). Every status
 * but DELETED is in exactly one; a tombstone is in none, so no list and no
 * filter can show one.
 */
export const DOCUMENT_STATES = [
  "uploaded",
  "reading",
  "needs_review",
  "confirmed",
  "unsupported",
  "failed",
] as const;
export const documentStateSchema = z.enum(DOCUMENT_STATES);
export type DocumentState = z.infer<typeof documentStateSchema>;

/**
 * Each status in its state. Every status is placed: a new one fails the type
 * until someone decides how a person sees it. REFUSED, BLOCKED_BY_POLICY and
 * READ are "unsupported": this version reads the file no further, and only
 * another file helps. READ is where documents read before the fields step
 * rest; it never moves, so "reading" would promise a change that never comes.
 * FAILED alone is "failed": something went wrong, and Try again may help.
 */
const STATE_OF: Readonly<Record<DocumentStatus, DocumentState | null>> = {
  UPLOADED: "uploaded",
  READING: "reading",
  READ: "unsupported",
  CLASSIFYING: "reading",
  EXTRACTING: "reading",
  NEEDS_REVIEW: "needs_review",
  CONFIRMED: "confirmed",
  FAILED: "failed",
  REFUSED: "unsupported",
  BLOCKED_BY_POLICY: "unsupported",
  UNSUPPORTED: "unsupported",
  DELETED: null,
};

/** The state a person sees a status in, or null for DELETED, which is in none. */
export function documentStateOf(status: DocumentStatus): DocumentState | null {
  return STATE_OF[status];
}

/** The statuses a state holds, for the list's filter. Never DELETED. */
export function statusesInState(
  state: DocumentState,
): readonly DocumentStatus[] {
  return DOCUMENT_STATUSES.filter((status) => STATE_OF[status] === state);
}

/** Every status a list may show: all but DELETED. */
export const LISTED_DOCUMENT_STATUSES: readonly DocumentStatus[] =
  DOCUMENT_STATUSES.filter((status) => STATE_OF[status] !== null);

/** The kinds as a schema. A test holds it equal to the keys of DOCUMENT_KINDS. */
export const DOCUMENT_KIND_IDS = [
  "pdf",
  "png",
  "jpeg",
  "xlsx",
  "csv",
] as const satisfies readonly DocumentKind[];
export const documentKindSchema = z.enum(DOCUMENT_KIND_IDS);

export const documentListQuerySchema = pageQuerySchema.extend({
  /** One of the six states; none lists every state. Text in the address bar, never a boolean. */
  state: documentStateSchema.optional(),
});
export type DocumentListQuery = z.infer<typeof documentListQuerySchema>;

/** One row of the Documents page: enough to find a document, and nothing of its content. */
export const documentListRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** From the stored key the server made at upload. Null only for a kind the upload no longer takes. */
  kind: documentKindSchema.nullable(),
  byteSize: z.int().min(0),
  state: documentStateSchema,
  createdAt: z.iso.datetime(),
});
export type DocumentListRow = z.infer<typeof documentListRowSchema>;
export const documentListSchema = pageEnvelope(documentListRowSchema);

/** The answer to an upload: the document, and whether it was already there. */
export const documentUploadSchema = documentViewSchema.extend({
  duplicate: z.boolean(),
});
export type DocumentUpload = z.infer<typeof documentUploadSchema>;
export const documentUploadResponseSchema = dataEnvelope(documentUploadSchema);

/**
 * Why an upload was deleted. A person's own deletion is PERSON; the retention
 * sweep's is RETENTION. No request can choose the reason: the route always
 * deletes as the person (ADR 0090).
 */
export const DOCUMENT_DELETE_REASONS = ["PERSON", "RETENTION"] as const;
export const documentDeleteReasonSchema = z.enum(DOCUMENT_DELETE_REASONS);
export type DocumentDeleteReason = z.infer<typeof documentDeleteReasonSchema>;

/**
 * Why a delete was refused with 409, sent as `details[0].message` with
 * `path: "document"`: a confirmed document is reopened first.
 */
export const DOCUMENT_DELETE_REFUSALS = ["document_confirmed"] as const;
export const documentDeleteRefusalSchema = z.enum(DOCUMENT_DELETE_REFUSALS);
export type DocumentDeleteRefusal = z.infer<typeof documentDeleteRefusalSchema>;

/**
 * The answer to a delete. A second delete of the same upload answers the same
 * (200), with the time of the first, so a retry is safe.
 */
export const documentDeletedSchema = z.object({
  id: z.uuid(),
  status: z.literal("DELETED"),
  deletedAt: z.iso.datetime(),
});
export type DocumentDeleted = z.infer<typeof documentDeletedSchema>;
export const documentDeletedResponseSchema = dataEnvelope(
  documentDeletedSchema,
);

/** The path of one document, such as /api/v1/documents/<id>. */
export function documentPath(documentId: string): string {
  return apiPath(`/documents/${documentId}`);
}

/** The path of a document's stored file, for drawing: /api/v1/documents/<id>/file. */
export function documentFilePath(documentId: string): string {
  return apiPath(`/documents/${documentId}/file`);
}

/**
 * The one media type the file route answers with, and the one the web accepts.
 * Both sides read this constant, so a proxy's page can never pass for the file.
 */
export const DOCUMENT_FILE_MEDIA_TYPE = "application/pdf";

/** The media types of a stored picture the file route may answer with (ADR 0085). */
export const DOCUMENT_PICTURE_MEDIA_TYPES = [
  "image/png",
  "image/jpeg",
] as const;
export type DocumentPictureMediaType =
  (typeof DOCUMENT_PICTURE_MEDIA_TYPES)[number];

/** Every media type the file route may answer with: the PDF, or a picture. */
export const DOCUMENT_FILE_MEDIA_TYPES = [
  DOCUMENT_FILE_MEDIA_TYPE,
  ...DOCUMENT_PICTURE_MEDIA_TYPES,
] as const;
export type DocumentFileMediaType = (typeof DOCUMENT_FILE_MEDIA_TYPES)[number];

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

// ---- What the reader found, for the next steps to draw ------------------------

/** Why a segment of text may be one nobody can see. The reader's rules say which. */
export const DOCUMENT_HIDDEN_REASONS = [
  "white_text",
  "tiny_text",
  "off_page",
  "invisible_mode",
  "unverified_colour",
  "squeezed_text",
  /** A cell of a hidden sheet, row or column of a spreadsheet. */
  "hidden_cell",
] as const;
export type DocumentHiddenReason = (typeof DOCUMENT_HIDDEN_REASONS)[number];

/**
 * How well a vision model could read one line of a picture. The model says the
 * word; the server maps it to a fixed ceiling on confidence (ADR 0085). The
 * model writes no number.
 */
export const DOCUMENT_LEGIBILITIES = ["clear", "faint", "unsure"] as const;
export const documentLegibilitySchema = z.enum(DOCUMENT_LEGIBILITIES);
export type DocumentLegibility = z.infer<typeof documentLegibilitySchema>;

/** Who read the words of a page: the PDF text layer, or a vision model looking at a picture. */
export const DOCUMENT_PAGE_READERS = ["TEXT_LAYER", "MODEL"] as const;
export const documentPageReaderSchema = z.enum(DOCUMENT_PAGE_READERS);
export type DocumentPageReader = z.infer<typeof documentPageReaderSchema>;

export const documentSegmentFlagSchema = z.discriminatedUnion("flag", [
  z.object({
    flag: z.literal("hidden"),
    reason: z.enum(DOCUMENT_HIDDEN_REASONS),
  }),
  /** Not horizontal: its box is right, but it was not merged into rows. */
  z.object({ flag: z.literal("rotated") }),
  /** A model read this line from a picture: a claim, not a text layer (ADR 0085). */
  z.object({
    flag: z.literal("model_read"),
    legibility: documentLegibilitySchema,
  }),
]);
export type DocumentSegmentFlag = z.infer<typeof documentSegmentFlagSchema>;

/** One piece of text on a page: where it is, never what it says. */
export const documentSegmentSchema = z.object({
  /** s1, s2, ... across the whole document. */
  id: z.string().regex(/^s[1-9][0-9]*$/),
  row: z.int().min(0),
  /** [x, y, width, height] as fractions of the page, from its top left corner. */
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  fontSize: z.number(),
  flags: z.array(documentSegmentFlagSchema),
});
export type DocumentSegment = z.infer<typeof documentSegmentSchema>;

export const documentPageLayoutSchema = z.object({
  pageNo: z.int().min(1),
  widthPt: z.number(),
  heightPt: z.number(),
  /** The page's own rotation. Text in a rotated page is not read in reading order. */
  rotation: z.int(),
  /** Rows stored before the vision reader read back as the text layer. */
  readBy: documentPageReaderSchema.default("TEXT_LAYER"),
  segments: z.array(documentSegmentSchema),
});
export type DocumentPageLayout = z.infer<typeof documentPageLayoutSchema>;

export const documentPagesSchema = z.object({
  documentId: z.uuid(),
  pages: z.array(documentPageLayoutSchema),
});
export type DocumentPages = z.infer<typeof documentPagesSchema>;
export const documentPagesResponseSchema = dataEnvelope(documentPagesSchema);
