import { Inject, Injectable } from "@nestjs/common";
import type {
  DocumentConfirmation as ConfirmationAnswer,
  DocumentFieldDecision,
  DocumentFieldDecisionBody,
  DocumentLineDecision,
  DocumentLineDecisionBody,
  DocumentTypeDecision as TypeAnswer,
  DocumentTypeDecisionBody,
} from "@orderpilot/shared";
import { DocumentClock } from "./document-clock.js";
import { DocumentEvents } from "./document-events.js";
import { DocumentFilingService } from "./document-filing.service.js";
import { DocumentFieldsReadService } from "./document-fields-read.service.js";
import { DocumentPayeeService } from "./document-payee.service.js";
import { DocumentQueue } from "./document-queue.js";
import {
  DocumentReviewAuditor,
  type FieldChange,
} from "./document-review-auditor.js";
import {
  DocumentReviewRunner,
  done,
  refuse,
  vanished,
  type Outcome,
} from "./document-review-runner.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import { classificationViewOf } from "./document-view.js";
import {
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
 * written after it (DocumentReviewRunner). Who a proforma invoice asks to be
 * paid is decided beside the fields, in DocumentPayeeService.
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
    @Inject(DocumentReviewRunner) private readonly runner: DocumentReviewRunner,
    @Inject(DocumentQueue) private readonly queue: DocumentQueue,
    @Inject(DocumentFilingService)
    private readonly filing: DocumentFilingService,
    @Inject(DocumentEvents) private readonly events: DocumentEvents,
    @Inject(DocumentPayeeService)
    private readonly payees: DocumentPayeeService,
  ) {}

  async decideField(
    actor: DocumentActor,
    id: string,
    fieldId: string,
    body: DocumentFieldDecisionBody,
    request: DocumentRequest,
  ): Promise<DocumentFieldDecision> {
    await this.gate.open(actor, id, request, "field.review");
    return this.runner.run(
      actor,
      id,
      "field.review",
      request,
      "fieldVersion",
      () => this.fieldInLock(actor, id, fieldId, body, request),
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
    return this.runner.run(
      actor,
      id,
      "line.review",
      request,
      "documentVersion",
      () => this.lineInLock(actor, id, lineIndex, body, request),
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
    const result = await this.runner.run(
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
    return this.runner.run(
      actor,
      id,
      "confirm",
      request,
      "documentVersion",
      () => this.confirmInLock(actor, id, documentVersion, request),
    );
  }

  async reopen(
    actor: DocumentActor,
    id: string,
    documentVersion: number,
    request: DocumentRequest,
  ): Promise<ConfirmationAnswer> {
    await this.gate.open(actor, id, request, "reopen");
    return this.runner.run(
      actor,
      id,
      "reopen",
      request,
      "documentVersion",
      () => this.reopenInLock(actor, id, documentVersion, request),
    );
  }

  private async fieldInLock(
    actor: DocumentActor,
    id: string,
    fieldId: string,
    body: DocumentFieldDecisionBody,
    request: DocumentRequest,
  ): Promise<Outcome<DocumentFieldDecision>> {
    const locked = await this.runner.lockedForReview(id);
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
    const locked = await this.runner.lockedForReview(id);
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
    let readsToConfirm: readonly string[] | null = null;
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
      readsToConfirm = check.asRead;
    }
    if (await this.payees.isLeft(locked)) return refuse("payee_left");

    // Nothing is written before this line, and nothing is refused after it.
    const at = this.clock.now();
    let asRead = 0;
    if (readsToConfirm !== null) {
      asRead = await this.documents.confirmAsRead(id, readsToConfirm, {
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
    // Before the audit rows, whose writer holds the one audit chain until the commit.
    await this.events.confirmed(actor, after, typeCheck.checksFields, request);
    const payee = await this.payees.reportConfirmed(actor, after, request);
    await this.auditor.documentConfirmed(
      actor,
      {
        documentId: id,
        confirmedAsRead: asRead,
        documentVersion: after.version,
        documentType: decidedTypeOf(locked),
        readAs: typeCheck.checksFields ? locked.readAs : null,
        payee,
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
