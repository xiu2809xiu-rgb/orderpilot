import { Inject, Injectable } from "@nestjs/common";
import { DOCUMENT_VALUE_CODES, type FieldIssue } from "@orderpilot/shared";
import {
  ConflictError,
  NotFoundError,
  ValidationFailedError,
  type DomainError,
} from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import {
  DocumentReviewAuditor,
  type ReviewRefusalCode,
  type ReviewRoute,
} from "./document-review-auditor.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import {
  DocumentAlreadyStoredError,
  DocumentRepository,
} from "./document.repository.js";
import { isLive } from "./domain/document-erasure.js";

/** A refusal, carried out of the transaction so that its audit row is not rolled back with it. */
export interface Refusal {
  readonly ok: false;
  readonly code: ReviewRefusalCode;
  /** The field's id, only when the field exists. */
  readonly fieldId?: string;
  /** Replaces the single detail a code gets by default (fields_left names every field). */
  readonly details?: readonly FieldIssue[];
}
export type Outcome<T> = { readonly ok: true; readonly value: T } | Refusal;

export const done = <T>(value: T): Outcome<T> => ({ ok: true, value });
export const refuse = (
  code: ReviewRefusalCode,
  extra: Pick<Refusal, "fieldId" | "details"> = {},
): Refusal => ({ ok: false, code, ...extra });

/** An impossible state under the lock: thrown, so the transaction rolls back what was written. */
export const vanished = (): RangeError =>
  new RangeError("The locked document or its fields vanished.");

const CONFLICT_TEXT: Readonly<Partial<Record<ReviewRefusalCode, string>>> = {
  stale: "This changed since you loaded it. Reload it and try again.",
  not_in_review: "This document is not waiting for review.",
  fields_left: "Some fields still need a decision.",
  warning_blocks_confirm:
    "This document cannot be confirmed while it carries this warning.",
  already_stored: "The same file is already being read as another document.",
  type_left: "The type of this document still needs a decision.",
  not_read_as_type: "The fields of this document were not read as this type.",
  not_classified:
    "This document was read before its type was, so it has none to decide.",
  order_made:
    "An order was made from this document, so it cannot be reopened. Void the order first.",
  payee_left: "Who this document asks to be paid still needs a decision.",
  payee_not_asked: "This document asks nobody to be paid.",
};

/** What was sent that cannot be taken, and the part of the body it was sent in. */
const BODY_PATH: Readonly<Partial<Record<ReviewRefusalCode, string>>> = {
  ...Object.fromEntries(DOCUMENT_VALUE_CODES.map((code) => [code, "value"])),
  must_be_typed: "action",
  must_be_chosen: "action",
  nothing_to_confirm: "action",
  same_as_hidden_text: "action",
  vendor_not_found: "vendorNo",
  made_out_to_us: "issuer",
  detail_printed: "details",
  detail_not_read: "details",
};

/** One shape for someone else's document, an unknown id and an unknown field. */
const UNKNOWN: ReadonlySet<ReviewRefusalCode> = new Set<ReviewRefusalCode>([
  "not_found",
  "out_of_scope",
  "field_not_found",
  "line_not_found",
]);

/**
 * The error a refusal is answered with. The code is the `message` of a detail,
 * as the upload's refusals do, so that the web words each one itself. Never a
 * value: the typed one is not here to echo.
 */
function errorFor(refusal: Refusal, versionPath: string): DomainError {
  const { code } = refusal;
  if (UNKNOWN.has(code)) return new NotFoundError("Document");
  const inBody = BODY_PATH[code];
  if (inBody !== undefined) {
    return new ValidationFailedError([
      ...(refusal.details ?? [{ path: inBody, message: code }]),
    ]);
  }
  const details = refusal.details ?? [
    { path: code === "stale" ? versionPath : "document", message: code },
  ];
  return new ConflictError(CONFLICT_TEXT[code] ?? "This cannot be done now.", [
    ...details,
  ]);
}

/**
 * Carries out a person's decision about a document in one transaction, and
 * turns a refusal into its audit row and its answer (ADR 0084). The services
 * that decide fields, lines, the type and the payee share it, so a refusal
 * looks the same whichever of them gives it.
 */
@Injectable()
export class DocumentReviewRunner {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentReviewAuditor)
    private readonly auditor: DocumentReviewAuditor,
  ) {}

  /** Runs the work, which starts with the document's lock. A refusal has written nothing. */
  async run<T>(
    actor: DocumentActor,
    id: string,
    route: ReviewRoute,
    request: DocumentRequest,
    versionPath: string,
    work: () => Promise<Outcome<T>>,
  ): Promise<T> {
    let outcome: Outcome<T>;
    try {
      outcome = await this.database.transaction(work);
    } catch (error) {
      if (!(error instanceof DocumentAlreadyStoredError)) throw error;
      // Reopening put this document back inside the unique index, and the same file is there.
      outcome = refuse("already_stored");
    }
    if (outcome.ok) return outcome.value;
    await this.auditor.refused(
      actor,
      id,
      outcome.code,
      route,
      request,
      outcome.fieldId,
    );
    throw errorFor(outcome, versionPath);
  }

  /** The row under the lock, only if it is waiting for review. */
  async lockedForReview(id: string): Promise<DocumentRecord | Refusal> {
    const locked = await this.documents.lock(id);
    // A deleted upload is an unknown id, so the page can say it was removed (ADR 0090).
    if (locked === null || !isLive(locked)) return refuse("not_found");
    return locked.status === "NEEDS_REVIEW" ? locked : refuse("not_in_review");
  }
}
