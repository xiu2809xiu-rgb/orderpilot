import { Inject, Injectable, Logger } from "@nestjs/common";
import type {
  AuditActor,
  DocumentDeleteReason,
  DocumentStatus,
} from "@orderpilot/shared";
import { AuditService } from "../../audit/audit.service.js";
import type { DocumentActor, DocumentRequest } from "./document-types.js";

/** The retention sweep acts for no signed-in person: the audit row says so, and the row's reason says why. */
export const RETENTION_ACTOR: AuditActor = {
  kind: "system",
  name: "document-retention",
};

/** Why a delete by the route was refused, as the audit row says it. */
export type DeleteRefusalCode = "not_found" | "document_confirmed";

/**
 * Writes the audit rows of deleting an upload (ADR 0090). Flat scalars: ids,
 * a size, counts, codes. Never the file name, a hash of the text, the text or a
 * field value. The upload's own hash is already in the `document.uploaded` row,
 * which is append-only, so this row does not repeat it. The key of a reason is
 * `reasonCode`, never `reason` (the audit view masks `reason`).
 */
@Injectable()
export class DocumentDeleteAuditor {
  private readonly logger = new Logger(DocumentDeleteAuditor.name);

  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  /** The upload was erased. Joins the caller's transaction, so a rolled-back delete leaves no row. */
  async deleted(
    by: AuditActor,
    facts: {
      readonly documentId: string;
      readonly byteSize: number;
      readonly statusBefore: DocumentStatus;
      readonly reason: DocumentDeleteReason;
      readonly pages: number;
      readonly fields: number;
      /** 0 or 1: whether a type row was stored. */
      readonly classified: number;
      readonly demoSession: boolean;
    },
    request: { readonly ip: string | null; readonly traceId: string },
  ): Promise<void> {
    await this.audit.record({
      actor: by,
      action: "document.deleted",
      entityType: "Document",
      entityId: facts.documentId,
      summary:
        facts.reason === "PERSON"
          ? "An upload was deleted by the person who stored it"
          : "An upload was removed because it was kept long enough",
      changes: {
        documentId: facts.documentId,
        byteSize: facts.byteSize,
        statusBefore: facts.statusBefore,
        reasonCode: facts.reason,
        pagesErased: facts.pages,
        fieldsErased: facts.fields,
        classifiedErased: facts.classified,
        demoSession: facts.demoSession,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }

  /** The stored file was removed after the commit. A failed write is logged: the sweep does not repeat the deletion once it is marked. */
  async objectDeleted(
    by: AuditActor,
    facts: {
      readonly documentId: string;
      readonly reason: DocumentDeleteReason;
    },
    traceId: string,
  ): Promise<void> {
    try {
      await this.audit.record({
        actor: by,
        action: "document.object-deleted",
        entityType: "Document",
        entityId: facts.documentId,
        summary: "The stored file of a deleted upload was removed",
        changes: { documentId: facts.documentId, reasonCode: facts.reason },
        traceId,
      });
    } catch (error) {
      this.logger.error(
        {
          traceId,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "Could not audit the removal of the file of a deleted upload",
      );
    }
  }

  /**
   * The route refused: an id that is not there or is someone else's (one
   * answer, one code) or a confirmed document. Written every time and outside
   * any transaction, as the other refusals of the document routes are, and a
   * failed write is logged and never changes the answer. A refusal of the
   * permission guard is the guard's own row.
   */
  async refused(
    actor: DocumentActor,
    documentId: string,
    code: DeleteRefusalCode,
    request: DocumentRequest,
  ): Promise<void> {
    try {
      await this.audit.record({
        actor: { kind: "user", userId: actor.userId, role: actor.role },
        action: "document.delete-refused",
        entityType: "Document",
        entityId: documentId,
        summary: `${actor.displayName} was refused deleting an upload`,
        changes: {
          reasonCode: code,
          route: "delete",
          outcome: "refused",
          demoSession: actor.demo,
        },
        ip: request.ip,
        traceId: request.traceId,
      });
    } catch (error) {
      this.logger.error(
        {
          traceId: request.traceId,
          action: "document.delete-refused",
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "Could not audit a refused delete of an upload",
      );
    }
  }
}
