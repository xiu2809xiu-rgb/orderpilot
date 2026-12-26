import { Inject, Injectable } from "@nestjs/common";
import {
  DOCUMENT_VALUE_CODES,
  type DocumentConfirmation as ConfirmationAnswer,
  type DocumentFieldDecision,
  type DocumentFieldDecisionBody,
  type DocumentLineDecision,
  type DocumentLineDecisionBody,
  type DocumentTypeDecision as TypeAnswer,
  type DocumentTypeDecisionBody,
  type FieldIssue,
} from "@orderpilot/shared";
import {
  ConflictError,
  NotFoundError,
  ValidationFailedError,
  type DomainError,
} from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import { DocumentClock } from "./document-clock.js";
import { DocumentEvents } from "./document-events.js";
import { DocumentFilingService } from "./document-filing.service.js";
import { DocumentFieldsReadService } from "./document-fields-read.service.js";
import { DocumentQueue } from "./document-queue.js";
import {
  DocumentReviewAuditor,
  type FieldChange,
  type ReviewRefusalCode,
  type ReviewRoute,
} from "./document-review-auditor.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import { classificationViewOf } from "./document-view.js";
import {
  DocumentAlreadyStoredError,
  DocumentRepository,
  type StoredExtraction,
} from "./document.repository.js";
import { decidedTypeOf } from "./domain/confirmed-document.js";
import { isLive } from "./domain/document-erasure.js";
import { DocumentConfirmation } from "./domain/review/document-confirmation.js";
import { FieldReview, type FieldAction } from "./domain/review/field-review.js";
import { ReviewProjection } from "./domain/review/review-view.js";
import { mustBeChosen } from "./domain/extraction/type-routing.js";
import {
  servesStoredOrNone,
  TypeDecision,
} from "./domain/review/type-decision.js";

/** A refusal, carried out of the transaction so that its audit row is not rolled back with it. */
interface Refusal {
  readonly ok: false;
  readonly code: ReviewRefusalCode;
  /** The field's id, only when the field exists. */
  readonly fieldId?: string;
  /** Replaces the single detail a code gets by default (fields_left names every field). */
  readonly details?: readonly FieldIssue[];
}
type Outcome<T> = { readonly ok: true; readonly value: T } | Refusal;

const done = <T>(value: T): Outcome<T> => ({ ok: true, value });
const refuse = (
  code: ReviewRefusalCode,
  extra: Pick<Refusal, "fieldId" | "details"> = {},
): Refusal => ({ ok: false, code, ...extra });

/** An impossible state under the lock: thrown, so the transaction rolls back what was written. */
const vanished = (): RangeError =>
  new RangeError("The locked document or its fields vanished.");

const VALUE_CODES: readonly string[] = DOCUMENT_VALUE_CODES;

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
};

const VALIDATION_TEXT: Readonly<Partial<Record<ReviewRefusalCode, string>>> = {
  must_be_typed:
    "This field was read from text that cannot be confirmed. Type the value you can see on the page.",
  must_be_chosen:
    "This type was read from text that cannot be confirmed. Choose the type you see on the page.",
  nothing_to_confirm: "There is no value to confirm. Type one.",
  same_as_hidden_text:
    "That is the text the reader took from a hidden or instruction-like piece. Type what you can see on the page.",
};

/**
 * The error a refusal is answered with. The code is the `message` of a detail,
 * as the upload's refusals do, so that the web words each one itself. Never a
 * value: the typed one is not here to echo.
 */
function errorFor(refusal: Refusal, versionPath: string): DomainError {
  const { code } = refusal;
  if (
    code === "not_found" ||
    code === "out_of_scope" ||
    code === "field_not_found" ||
    code === "line_not_found"
  ) {
    // One shape for someone else's document, an unknown id and an unknown field.
    return new NotFoundError("Document");
  }
  if (VALUE_CODES.includes(code) || code in VALIDATION_TEXT) {
    return new ValidationFailedError([
      {
        path: code in VALIDATION_TEXT ? "action" : "value",
        message: code,
      },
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
 * A person's decisions about the fields of their own document (P-18, step 6,
 * ADR 0084): confirm, correct or reopen a field, drop or restore a line,
 * confirm the document and reopen it. Nothing here calls a model.
 *
 * Every route runs the same checks in the same order. The price rule and the
 * scope first (the gate of the fields route, shared), then one transaction:
 * the document row's lock, its state, the field, its version and the value.
 * The lock is what makes a confirm and a reopen take turns, so a document is
 * never CONFIRMED with an undecided field, and no field changes once it is.
 * A refusal ends the transaction with nothing written, and its audit row is
 * written after it.
 */
@Injectable()
export class DocumentFieldsReviewService {
  private readonly review = new FieldReview();
  private readonly confirmation = new DocumentConfirmation();
  private readonly projection = new ReviewProjection();
  private readonly typeDecision = new TypeDecision();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentFieldsReadService)
    private readonly gate: DocumentFieldsReadService,
    @Inject(DocumentReviewAuditor)
    private readonly auditor: DocumentReviewAuditor,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
    @Inject(Database) private readonly database: Database,
    @Inject(DocumentQueue) private readonly queue: DocumentQueue,
    @Inject(DocumentFilingService)
    private readonly filing: DocumentFilingService,
    @Inject(DocumentEvents) private readonly events: DocumentEvents,
  ) {}

  async decideField(
    actor: DocumentActor,
    id: string,
    fieldId: string,
    body: DocumentFieldDecisionBody,
    request: DocumentRequest,
  ): Promise<DocumentFieldDecision> {
    await this.gate.open(actor, id, request, "field.review");
    return this.run(actor, id, "field.review", request, "fieldVersion", () =>
      this.fieldInLock(actor, id, fieldId, body, request),
    );
  }

  async decideLine(
    actor: DocumentActor,
    id: string,
    lineIndex: number,
    body: DocumentLineDecisionBody,
    request: DocumentRequest,
  ): Promise<DocumentLineDecision> {
    await this.gate.open(actor, id, request, "line.review");
    return this.run(actor, id, "line.review", request, "documentVersion", () =>
      this.lineInLock(actor, id, lineIndex, body, request),
    );
  }

  /**
   * Confirm, choose or change the type of a document (A-1, ADR 0095). A
   * customer PO decision for a document whose fields were never read starts the
   * PO reader: the job is added after the commit, and if that add is lost the
   * sweep adds it again.
   */
  async decideType(
    actor: DocumentActor,
    id: string,
    body: DocumentTypeDecisionBody,
    request: DocumentRequest,
  ): Promise<TypeAnswer> {
    await this.gate.open(actor, id, request, "type.review");
    const result = await this.run(
      actor,
      id,
      "type.review",
      request,
      "documentVersion",
      () => this.typeInLock(actor, id, body, request),
    );
    if (result.startedRun !== null) {
      await this.queue.enqueueFields(id, result.startedRun, request.traceId);
    }
    return result.answer;
  }

  async confirm(
    actor: DocumentActor,
    id: string,
    documentVersion: number,
    request: DocumentRequest,
  ): Promise<ConfirmationAnswer> {
    await this.gate.open(actor, id, request, "confirm");
    return this.run(actor, id, "confirm", request, "documentVersion", () =>
      this.confirmInLock(actor, id, documentVersion, request),
    );
  }

  async reopen(
    actor: DocumentActor,
    id: string,
    documentVersion: number,
    request: DocumentRequest,
  ): Promise<ConfirmationAnswer> {
    await this.gate.open(actor, id, request, "reopen");
    return this.run(actor, id, "reopen", request, "documentVersion", () =>
      this.reopenInLock(actor, id, documentVersion, request),
    );
  }

  /** Runs the work in one transaction, and turns a refusal into its audit row and its answer. */
  private async run<T>(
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
  private async lockedForReview(id: string): Promise<DocumentRecord | Refusal> {
    const locked = await this.documents.lock(id);
    // A deleted upload is an unknown id, so the page can say it was removed (ADR 0090).
    if (locked === null || !isLive(locked)) return refuse("not_found");
    return locked.status === "NEEDS_REVIEW" ? locked : refuse("not_in_review");
  }

  private async fieldInLock(
    actor: DocumentActor,
    id: string,
    fieldId: string,
    body: DocumentFieldDecisionBody,
    request: DocumentRequest,
  ): Promise<Outcome<DocumentFieldDecision>> {
    const locked = await this.lockedForReview(id);
    if ("ok" in locked) return locked;
    // Not decided while the type to act on is not the type the fields were read as (A-1, A-2).
    if (!servesStoredOrNone(locked)) return refuse("not_in_review");
    const extraction = await this.documents.extractionOf(id);
    const field = extraction?.fields.find((f) => f.id === fieldId);
    if (extraction === null || field === undefined) {
      return refuse("field_not_found");
    }
    const action: FieldAction =
      body.action === "correct"
        ? { action: "correct", value: body.value }
        : { action: body.action };

    if (field.fieldVersion !== body.fieldVersion) {
      // The same person sending the same decision twice: answered as it stands, written once.
      if (
        this.review.isRepeat(field, body.fieldVersion, action, actor.userId)
      ) {
        return done(this.fieldAnswer(locked, extraction, fieldId));
      }
      return refuse("stale", { fieldId });
    }
    // Reopening what nobody decided changes nothing: no new version and no trail row that claims it did.
    if (action.action === "reopen" && field.reviewStatus === "PENDING") {
      return done(this.fieldAnswer(locked, extraction, fieldId));
    }
    const decision = this.review.decide(field, action);
    if (!decision.ok) return refuse(decision.code, { fieldId });

    const written = await this.documents.decideField(
      id,
      fieldId,
      field.fieldVersion,
      {
        status: decision.status,
        finalValue: decision.finalValue,
        reviewedById: decision.status === "PENDING" ? null : actor.userId,
        reviewedAt: decision.status === "PENDING" ? null : this.clock.now(),
      },
    );
    // The row is locked and the version was just read under that lock, so a false here is a bug.
    // A returned refusal commits what was written, so after a write it must throw to roll back.
    if (!written)
      throw new RangeError("The locked field changed under the lock.");
    await this.documents.bumpVersion(id);
    await this.filing.refresh(id);

    const after = await this.documents.findById(id);
    const stored = await this.documents.extractionOf(id);
    if (after === null || stored === null) throw vanished();
    const change: FieldChange =
      decision.status === "PENDING"
        ? "reopened"
        : decision.status === "CONFIRMED"
          ? "confirmed"
          : "corrected";
    await this.auditor.fieldChanged(
      actor,
      change,
      {
        documentId: id,
        field,
        fieldVersion: field.fieldVersion + 1,
        documentVersion: after.version,
        changedFromRead: decision.changedFromRead,
      },
      request,
    );
    return done(this.fieldAnswer(after, stored, fieldId));
  }

  private fieldAnswer(
    document: DocumentRecord,
    extraction: StoredExtraction,
    fieldId: string,
  ): DocumentFieldDecision {
    const field = extraction.fields.find((f) => f.id === fieldId);
    if (field === undefined) throw new RangeError("The field is not stored.");
    const cleared = this.projection.clearedList(extraction);
    return {
      field: this.projection.fieldOf(
        field,
        cleared.find((c) => c.fieldId === fieldId)?.reasons ?? [],
      ),
      documentVersion: document.version,
      cleared,
    };
  }

  private async lineInLock(
    actor: DocumentActor,
    id: string,
    lineIndex: number,
    body: DocumentLineDecisionBody,
    request: DocumentRequest,
  ): Promise<Outcome<DocumentLineDecision>> {
    const locked = await this.lockedForReview(id);
    if ("ok" in locked) return locked;
    if (!servesStoredOrNone(locked)) return refuse("not_in_review");
    const extraction = await this.documents.extractionOf(id);
    if (!extraction?.fields.some((f) => f.lineIndex === lineIndex)) {
      return refuse("line_not_found");
    }
    const wantDropped = body.action === "drop";
    const dropped = new Set(extraction.droppedLines);
    const answer = (
      document: DocumentRecord,
      current: StoredExtraction,
    ): DocumentLineDecision => ({
      lineIndex,
      dropped: current.droppedLines.includes(lineIndex),
      documentVersion: document.version,
      cleared: this.projection.clearedList(current),
    });

    // Already as asked: nothing to write, whatever version they saw. The wish is met, so a late
    // second delivery after another decision moved the version is answered, not refused.
    if (dropped.has(lineIndex) === wantDropped) {
      return done(answer(locked, extraction));
    }
    if (locked.version !== body.documentVersion) return refuse("stale");

    if (wantDropped) dropped.add(lineIndex);
    else dropped.delete(lineIndex);
    await this.documents.setDroppedLines(
      id,
      [...dropped].sort((a, b) => a - b),
    );
    await this.documents.bumpVersion(id);
    await this.filing.refresh(id);
    const after = await this.documents.findById(id);
    const stored = await this.documents.extractionOf(id);
    if (after === null || stored === null) throw vanished();
    await this.auditor.lineChanged(
      actor,
      wantDropped,
      { documentId: id, lineIndex, documentVersion: after.version },
      request,
    );
    return done(answer(after, stored));
  }

  private async confirmInLock(
    actor: DocumentActor,
    id: string,
    documentVersion: number,
    request: DocumentRequest,
  ): Promise<Outcome<ConfirmationAnswer>> {
    const locked = await this.documents.lock(id);
    if (locked === null || !isLive(locked)) return refuse("not_found");
    if (
      locked.status === "CONFIRMED" &&
      locked.confirmedById === actor.userId &&
      locked.version === documentVersion + 1
    ) {
      return done(this.documentAnswer(locked, 0));
    }
    if (locked.status !== "NEEDS_REVIEW") return refuse("not_in_review");
    if (locked.version !== documentVersion) return refuse("stale");

    // The type is decided before the document (A-1), and a type read now is confirmed only with the fields read as it (ADR 0096).
    const typeCheck = this.confirmation.typeCheck(
      locked.classification,
      locked.readAs,
    );
    if (!typeCheck.ok) return refuse(typeCheck.code);
    const at = this.clock.now();
    let asRead = 0;
    if (typeCheck.checksFields) {
      const extraction = await this.documents.extractionOf(id);
      if (extraction === null) return refuse("not_in_review");
      const check = this.confirmation.check(
        extraction.fields,
        extraction.droppedLines,
        extraction.warnings,
      );
      if (!check.ok && check.code === "warning_blocks_confirm") {
        return refuse(check.code);
      }
      if (!check.ok) {
        return refuse(check.code, {
          details: check.ids.map((fieldId) => ({
            path: fieldId,
            message: "fields_left",
          })),
        });
      }
      asRead = await this.documents.confirmAsRead(id, check.asRead, {
        userId: actor.userId,
        at,
      });
      await this.filing.refresh(id);
    }
    const moved = await this.documents.moveReview(
      id,
      { from: "NEEDS_REVIEW", to: "CONFIRMED" },
      locked.version,
      { userId: actor.userId, at },
    );
    if (!moved)
      throw new RangeError("The locked document changed under the lock.");
    const after = await this.documents.findById(id);
    if (after === null) throw vanished();
    // Before the audit row, whose writer holds the one audit chain until the commit.
    await this.events.confirmed(actor, after, typeCheck.checksFields, request);
    await this.auditor.documentConfirmed(
      actor,
      {
        documentId: id,
        confirmedAsRead: asRead,
        documentVersion: after.version,
        documentType: decidedTypeOf(locked),
        readAs: typeCheck.checksFields ? locked.readAs : null,
      },
      request,
    );
    return done(this.documentAnswer(after, asRead));
  }

  private async typeInLock(
    actor: DocumentActor,
    id: string,
    body: DocumentTypeDecisionBody,
    request: DocumentRequest,
  ): Promise<Outcome<{ answer: TypeAnswer; startedRun: number | null }>> {
    const locked = await this.documents.lock(id);
    if (locked === null || !isLive(locked)) return refuse("not_found");
    const stored = locked.classification;
    const outcome = this.typeDecision.decide(
      {
        status: locked.status,
        version: locked.version,
        classification: stored,
        readAs: locked.readAs,
        userId: actor.userId,
      },
      body.action === "confirm"
        ? { action: "confirm" }
        : { action: "change", type: body.type },
      body.documentVersion,
    );
    if (outcome.kind === "refuse") return refuse(outcome.code);
    if (outcome.kind !== "write") {
      // The same decision again: answered as it stands, written once, nothing started.
      return done({ answer: this.typeAnswer(locked, false), startedRun: null });
    }
    if (stored === null) throw vanished();

    const written = await this.documents.decideType(id, {
      type: outcome.type,
      userId: actor.userId,
      at: this.clock.now(),
    });
    if (!written) throw vanished();
    let after: DocumentRecord | null;
    if (outcome.startsFields) {
      after = await this.documents.startFieldsForType(id, locked.version);
      // The row is locked and the version was just read under that lock.
      if (after === null) {
        throw new RangeError("The locked document changed under the lock.");
      }
    } else {
      await this.documents.bumpVersion(id);
      after = await this.documents.findById(id);
    }
    if (after === null) throw vanished();
    await this.filing.refresh(id);

    const started = outcome.startsFields;
    if (outcome.how === "confirmed") {
      await this.auditor.typeConfirmed(
        actor,
        {
          documentId: id,
          type: outcome.type,
          confidence: stored.confidence,
          fieldsStarted: started,
          documentVersion: after.version,
        },
        request,
      );
    } else {
      await this.auditor.typeChanged(
        actor,
        {
          documentId: id,
          readType: stored.type,
          fromType: outcome.fromType,
          toType: outcome.type,
          mustBeChosen: mustBeChosen(stored),
          fieldsStarted: started,
          documentVersion: after.version,
        },
        request,
      );
    }
    return done({
      answer: this.typeAnswer(after, started),
      startedRun: started ? after.runNo : null,
    });
  }

  private typeAnswer(
    document: DocumentRecord,
    fieldsStarted: boolean,
  ): TypeAnswer {
    const classification = classificationViewOf(document.classification);
    if (classification === null) throw vanished();
    return {
      documentId: document.id,
      status: document.status,
      documentVersion: document.version,
      classification,
      fieldsStarted,
    };
  }

  private async reopenInLock(
    actor: DocumentActor,
    id: string,
    documentVersion: number,
    request: DocumentRequest,
  ): Promise<Outcome<ConfirmationAnswer>> {
    const locked = await this.documents.lock(id);
    if (locked === null || !isLive(locked)) return refuse("not_found");
    if (locked.status !== "CONFIRMED") return refuse("not_in_review");
    // Before the version check: making an order moves the version, and a page
    // that is a step behind should hear why, not just that it is stale.
    if (locked.orderNo !== null) return refuse("order_made");
    if (locked.version !== documentVersion) return refuse("stale");
    const moved = await this.documents.moveReview(
      id,
      { from: "CONFIRMED", to: "NEEDS_REVIEW" },
      locked.version,
      null,
    );
    if (!moved)
      throw new RangeError("The locked document changed under the lock.");
    const after = await this.documents.findById(id);
    if (after === null) throw vanished();
    await this.events.reopened(actor, locked, this.clock.now(), request);
    await this.auditor.documentReopened(
      actor,
      { documentId: id, documentVersion: after.version },
      request,
    );
    return done(this.documentAnswer(after, 0));
  }

  private documentAnswer(
    document: DocumentRecord,
    confirmedAsRead: number,
  ): ConfirmationAnswer {
    return {
      documentId: document.id,
      status: document.status,
      documentVersion: document.version,
      confirmedAt: document.confirmedAt?.toISOString() ?? null,
      confirmedById: document.confirmedById,
      confirmedAsRead,
    };
  }
}
