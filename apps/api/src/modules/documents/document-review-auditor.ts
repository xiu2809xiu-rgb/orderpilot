import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  DOCUMENT_FIELD_KINDS,
  type AuditActor,
  type ClassifiedDocumentType,
  type DocumentReviewRefusal,
  type ReadableDocumentType,
} from "@orderpilot/shared";
import { AuditService } from "../../audit/audit.service.js";
// One sampler for every document route: the picture module's class, not a copy.
import { RefusalSampler } from "../profile-pictures/domain/refusal-sampler.js";
import { DocumentClock } from "./document-clock.js";
import type { DocumentActor, DocumentRequest } from "./document-types.js";
import type { ReviewField } from "./domain/review/field-review.js";

/**
 * Why the review service refused, for the audit row: the codes a person is
 * answered with, and the ones only a refusal before any decision carries.
 */
export type ReviewRefusalCode =
  | DocumentReviewRefusal
  | "price_masked"
  | "not_found"
  | "out_of_scope"
  | "field_not_found"
  | "line_not_found";

/**
 * The refusals a person causes by mistake or by a stale page: one row a minute
 * for each person and reason is enough. Everything else is written each time:
 * a probe for someone else's document or an unknown id must leave a row for
 * every attempt, and so must a role that may not see prices.
 */
const SAMPLED: ReadonlySet<ReviewRefusalCode> = new Set<ReviewRefusalCode>([
  "blank",
  "too_long",
  "line_break",
  "unseen_character",
  "bad_format",
  "date_ambiguous",
  "number_ambiguous",
  "currency_ambiguous",
  "must_be_typed",
  "nothing_to_confirm",
  "same_as_hidden_text",
  "stale",
  "fields_left",
  // A person's own mistakes about a type (A-1): the page that sent them is out of date or never offered the choice.
  "must_be_chosen",
  "type_left",
  // Who a proforma invoice asks to be paid (#633): a page out of date, or an answer to mend. "made_out_to_us" is
  // left out on purpose: that one says a vendor's paper is our own, so every press leaves a row.
  "payee_left",
  "detail_printed",
  "detail_not_read",
  // not_read_as_type is left out on purpose: it is also reached by a direct call or a stale page, so every press leaves a row (ADR 0096).
]);

/** Which route was refused, as a fixed word. */
export type ReviewRoute =
  | "fields.read"
  | "field.review"
  | "line.review"
  | "confirm"
  | "reopen"
  | "type.review"
  | "payee.read"
  | "payee.review"
  // The order path reads a confirmed customer PO through the same gate (P-55).
  | "order.source";

export type FieldChange = "confirmed" | "corrected" | "reopened";

const FIELD_SUMMARY: Readonly<Record<FieldChange, string>> = {
  confirmed: "confirmed a field of a document",
  corrected: "corrected a field of a document",
  reopened: "reopened a field of a document",
};

function actorOf(actor: DocumentActor): AuditActor {
  return { kind: "user", userId: actor.userId, role: actor.role };
}

/**
 * Writes the audit rows of a person's decisions about a document (P-18, step
 * 6). Flat scalars only: ids, counts, codes, the kind and whether the final
 * value differs from the read one. Never a value, a printed or claimed text or
 * a file name (a typed value is a person's own words, and the audit view does
 * not mask it). The rows of a change join the caller's transaction, so a
 * rollback leaves none; a refusal changes nothing, so it is written outside
 * any transaction and a failed write is logged and never changes the answer.
 */
@Injectable()
export class DocumentReviewAuditor {
  private readonly logger = new Logger(DocumentReviewAuditor.name);
  private readonly sampler = new RefusalSampler();

  constructor(
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
  ) {}

  /** One field was decided. Joins the caller's transaction. */
  async fieldChanged(
    actor: DocumentActor,
    change: FieldChange,
    facts: {
      readonly documentId: string;
      readonly field: ReviewField;
      readonly fieldVersion: number;
      readonly documentVersion: number;
      readonly changedFromRead: boolean;
    },
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: actorOf(actor),
      action: `document.field-${change}`,
      entityType: "Document",
      entityId: facts.documentId,
      summary: `${actor.displayName} ${FIELD_SUMMARY[change]}`,
      changes: {
        documentId: facts.documentId,
        fieldId: facts.field.id,
        key: facts.field.key,
        kind: DOCUMENT_FIELD_KINDS[facts.field.key],
        changedFromRead: facts.changedFromRead,
        // The reader's reason codes, joined: a code is a fixed word, never text from the page.
        reasons: facts.field.reasons.join(","),
        fieldVersion: facts.fieldVersion,
        documentVersion: facts.documentVersion,
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }

  /** A whole line was dropped or kept again. Joins the caller's transaction. */
  async lineChanged(
    actor: DocumentActor,
    dropped: boolean,
    facts: {
      readonly documentId: string;
      readonly lineIndex: number;
      readonly documentVersion: number;
    },
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: actorOf(actor),
      action: dropped ? "document.line-dropped" : "document.line-restored",
      entityType: "Document",
      entityId: facts.documentId,
      summary: dropped
        ? `${actor.displayName} marked a line of a document as not a line`
        : `${actor.displayName} kept a line of a document again`,
      changes: {
        documentId: facts.documentId,
        lineIndex: facts.lineIndex,
        documentVersion: facts.documentVersion,
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }

  /**
   * A person confirmed the reader's type. Joins the caller's transaction.
   * Codes and counts only: never the words the type was read from.
   */
  async typeConfirmed(
    actor: DocumentActor,
    facts: {
      readonly documentId: string;
      readonly type: ClassifiedDocumentType;
      readonly confidence: number;
      readonly fieldsStarted: boolean;
      readonly documentVersion: number;
    },
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: actorOf(actor),
      action: "document.type-confirmed",
      entityType: "Document",
      entityId: facts.documentId,
      summary: `${actor.displayName} confirmed the type of a document`,
      changes: {
        documentId: facts.documentId,
        type: facts.type,
        confidence: facts.confidence,
        fieldsStarted: facts.fieldsStarted,
        documentVersion: facts.documentVersion,
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }

  /**
   * A person chose a type, the reader's own included. Joins the caller's
   * transaction. `fromType` is the decision it replaces, or the reader's type
   * when none was stored.
   */
  async typeChanged(
    actor: DocumentActor,
    facts: {
      readonly documentId: string;
      readonly readType: ClassifiedDocumentType;
      readonly fromType: ClassifiedDocumentType;
      readonly toType: ClassifiedDocumentType;
      readonly mustBeChosen: boolean;
      readonly fieldsStarted: boolean;
      readonly documentVersion: number;
    },
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: actorOf(actor),
      action: "document.type-changed",
      entityType: "Document",
      entityId: facts.documentId,
      summary: `${actor.displayName} chose the type of a document`,
      changes: {
        documentId: facts.documentId,
        readType: facts.readType,
        fromType: facts.fromType,
        toType: facts.toType,
        mustBeChosen: facts.mustBeChosen,
        fieldsStarted: facts.fieldsStarted,
        documentVersion: facts.documentVersion,
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }

  /** The document was confirmed, with the count of fields confirmed as read. Joins the caller's transaction. */
  async documentConfirmed(
    actor: DocumentActor,
    facts: {
      readonly documentId: string;
      readonly confirmedAsRead: number;
      readonly documentVersion: number;
      /** The decided type, or CUSTOMER_PO for a document read before A-1 (ADR 0087 reads it). */
      readonly documentType: ClassifiedDocumentType;
      /** The type the fields were read as, or null when none were confirmed (a type no reader reads yet). */
      readonly readAs: ReadableDocumentType | null;
      /** The vendor whose paper it is, and how its bank details compared (#633). Null for every other document. */
      readonly payee: {
        readonly vendorNo: string;
        readonly check: string;
      } | null;
    },
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: actorOf(actor),
      action: "document.confirmed",
      entityType: "Document",
      entityId: facts.documentId,
      summary: `${actor.displayName} confirmed the fields of a document`,
      changes: {
        documentId: facts.documentId,
        confirmedAsRead: facts.confirmedAsRead,
        documentType: facts.documentType,
        readAs: facts.readAs ?? "none",
        vendorNo: facts.payee?.vendorNo ?? "none",
        bankCheck: facts.payee?.check ?? "none",
        documentVersion: facts.documentVersion,
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }

  /** A confirmed document went back to review. Joins the caller's transaction. */
  async documentReopened(
    actor: DocumentActor,
    facts: { readonly documentId: string; readonly documentVersion: number },
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: actorOf(actor),
      action: "document.reopened",
      entityType: "Document",
      entityId: facts.documentId,
      summary: `${actor.displayName} reopened a confirmed document`,
      changes: {
        documentId: facts.documentId,
        documentVersion: facts.documentVersion,
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }

  /**
   * An order was made from a confirmed document. Joins the caller's
   * transaction, with the order's own audit row. Ids and numbers only.
   */
  async documentOrdered(
    actor: DocumentActor,
    facts: {
      readonly documentId: string;
      readonly orderNo: string;
      readonly documentVersion: number;
    },
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: actorOf(actor),
      action: "document.ordered",
      entityType: "Document",
      entityId: facts.documentId,
      summary: `${actor.displayName} made an order from a confirmed document`,
      changes: {
        documentId: facts.documentId,
        orderNo: facts.orderNo,
        documentVersion: facts.documentVersion,
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }

  /** The order made from a document was voided, so the document is open again. Joins the caller's transaction. */
  async documentOrderReleased(
    actor: DocumentActor,
    facts: {
      readonly documentId: string;
      readonly orderNo: string;
      readonly documentVersion: number;
    },
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: actorOf(actor),
      action: "document.order-released",
      entityType: "Document",
      entityId: facts.documentId,
      summary: `${actor.displayName} voided the order made from a document`,
      changes: {
        documentId: facts.documentId,
        orderNo: facts.orderNo,
        documentVersion: facts.documentVersion,
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }

  /**
   * The service refused. The id is the document asked for: a uuid that passed
   * the route's pipe, and never a typed value. `fieldId` is written only when
   * the field exists (a made-up one is probing, and is left out).
   */
  async refused(
    actor: DocumentActor,
    documentId: string,
    code: ReviewRefusalCode,
    route: ReviewRoute,
    request: DocumentRequest,
    fieldId?: string,
  ): Promise<void> {
    if (
      SAMPLED.has(code) &&
      !this.sampler.shouldWrite(
        `${actor.userId}|review|${code}`,
        this.clock.now(),
      )
    ) {
      return;
    }
    try {
      await this.audit.record({
        actor: actorOf(actor),
        action: "document.review-refused",
        entityType: "Document",
        entityId: documentId,
        summary: `${actor.displayName} was refused a decision on a document`,
        changes: {
          reasonCode: code,
          route,
          outcome: "refused",
          fieldId: fieldId ?? "",
          demoSession: actor.demo,
        },
        ip: request.ip,
        traceId: request.traceId,
      });
    } catch (error) {
      this.logger.error(
        {
          traceId: request.traceId,
          action: "document.review-refused",
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "Could not audit a refused document decision",
      );
    }
  }
}
