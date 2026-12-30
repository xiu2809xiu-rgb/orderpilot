import { Inject, Injectable, Logger } from "@nestjs/common";
import type {
  AuditActor,
  DocumentDeleted,
  DocumentDeleteReason,
} from "@orderpilot/shared";
import { ConflictError, NotFoundError } from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import { HANDLING_LIMIT_MS } from "../../events/domain/delivery-policy.js";
import { DocumentClock } from "./document-clock.js";
import { DocumentEvents } from "./document-events.js";
import { DocumentFilingService } from "./document-filing.service.js";
import {
  DocumentDeleteAuditor,
  RETENTION_ACTOR,
} from "./document-delete-auditor.js";
import { DocumentStore } from "./document-store.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import { DocumentRepository } from "./document.repository.js";
import { DocumentErasure } from "./domain/document-erasure.js";
import { isInScope } from "./domain/document-scope.js";

/** The usual 5 seconds of a transaction, after the longest wait for a handler of the document's events. */
export const ERASE_LIMIT_MS = HANDLING_LIMIT_MS + 5_000;

/** Who erases, and on whose behalf: the person who stored the upload, or the retention sweep. */
interface Eraser {
  readonly reason: DocumentDeleteReason;
  readonly audit: AuditActor;
  /** Null for retention: the column and the audit row say the system did it. */
  readonly deletedById: string | null;
  /** False for retention, which looks at every scope. */
  readonly onlyScopeOf: DocumentActor | null;
  readonly request: Pick<DocumentRequest, "ip" | "traceId">;
}

type Outcome =
  | {
      readonly kind: "erased";
      readonly before: DocumentRecord;
      readonly at: Date;
    }
  | { readonly kind: "already"; readonly at: Date }
  | { readonly kind: "confirmed" }
  | { readonly kind: "gone" };

/**
 * Deleting an upload (ADR 0090): the one code path of a person's delete and of
 * the retention sweep. One transaction waits for the handlers of the document's
 * events (ADR 0111), takes the row's lock, judges its status, removes the
 * pages, the extraction and the fields, turns the row into a tombstone (a new
 * run and version, so a late job finds the row has moved) and writes the audit
 * row. After the commit the stored file is removed: a failed
 * removal leaves the tombstone with no `objectDeletedAt`, and the sweep tries
 * again. The file goes after the commit so that a rolled-back delete never
 * loses a file whose row is still there.
 */
@Injectable()
export class DocumentEraseService {
  private readonly logger = new Logger(DocumentEraseService.name);
  private readonly erasure = new DocumentErasure();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentStore) private readonly store: DocumentStore,
    @Inject(DocumentDeleteAuditor)
    private readonly auditor: DocumentDeleteAuditor,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
    @Inject(Database) private readonly database: Database,
    @Inject(DocumentFilingService)
    private readonly filing: DocumentFilingService,
    @Inject(DocumentEvents) private readonly events: DocumentEvents,
  ) {}

  /**
   * A person deletes their own upload. Someone else's and an unknown id answer
   * 404 alike; a confirmed document answers 409 until it is reopened; a second
   * delete answers as the first did.
   */
  async deleteOwn(
    actor: DocumentActor,
    id: string,
    request: DocumentRequest,
  ): Promise<DocumentDeleted> {
    const outcome = await this.erase(id, {
      reason: "PERSON",
      audit: { kind: "user", userId: actor.userId, role: actor.role },
      deletedById: actor.userId,
      onlyScopeOf: actor,
      request,
    });
    if (outcome.kind === "gone") {
      await this.auditor.refused(actor, id, "not_found", request);
      throw new NotFoundError("Document");
    }
    if (outcome.kind === "confirmed") {
      await this.auditor.refused(actor, id, "document_confirmed", request);
      throw new ConflictError("Reopen this document before deleting it.", [
        { path: "document", message: "document_confirmed" },
      ]);
    }
    return {
      id,
      status: "DELETED",
      deletedAt: outcome.at.toISOString(),
    };
  }

  /**
   * Retention removes an upload that is not confirmed. "skipped" for one that
   * is gone, already deleted or confirmed in the meantime: none of these is an
   * error, and none stops the sweep's batch.
   */
  async purge(id: string, traceId: string): Promise<"erased" | "skipped"> {
    const outcome = await this.erase(id, {
      reason: "RETENTION",
      audit: RETENTION_ACTOR,
      deletedById: null,
      onlyScopeOf: null,
      request: { ip: null, traceId },
    });
    return outcome.kind === "erased" ? "erased" : "skipped";
  }

  /** A deleted upload whose file is still stored: the removal is tried again. True once it is gone. */
  async finishObject(id: string, traceId: string): Promise<boolean> {
    const row = await this.documents.findById(id);
    if (row?.status !== "DELETED" || row.objectDeletedAt !== null) return false;
    return this.removeObject(row, RETENTION_ACTOR, traceId);
  }

  private async erase(id: string, by: Eraser): Promise<Outcome> {
    const outcome = await this.database.transaction(
      async (): Promise<Outcome> => {
        await this.events.beforeErase(id);
        const row = await this.documents.lock(id);
        if (row === null) return { kind: "gone" };
        // Someone else's upload answers as an unknown id does, a deleted one included.
        if (by.onlyScopeOf !== null && !isInScope(row, by.onlyScopeOf)) {
          return { kind: "gone" };
        }
        const verdict = this.erasure.judge(row.status);
        if (verdict === "confirmed") return { kind: "confirmed" };
        if (verdict === "already") {
          return { kind: "already", at: row.deletedAt ?? this.clock.now() };
        }
        const content = await this.documents.contentCountsOf(id);
        const at = this.clock.now();
        const moved = await this.documents.eraseContent(id, {
          now: at,
          reason: by.reason,
          deletedById: by.deletedById,
        });
        // Under the lock, in a status the judgement just allowed: a false is a bug, so roll back.
        if (!moved) throw new RangeError("The locked upload did not move.");
        // The tombstone stays for the upload limits; the filing and the values in its events do not.
        await this.filing.remove(id);
        await this.events.erased(id);
        await this.auditor.deleted(
          by.audit,
          {
            documentId: id,
            byteSize: row.byteSize,
            statusBefore: row.status,
            reason: by.reason,
            pages: content.pages,
            fields: content.fields,
            classified: content.classified,
            demoSession: row.sessionFamilyId !== null,
          },
          by.request,
        );
        return { kind: "erased", before: row, at };
      },
      { timeoutMs: ERASE_LIMIT_MS },
    );
    if (outcome.kind === "erased") {
      await this.removeObject(
        outcome.before,
        by.audit,
        by.request.traceId,
        by.reason,
      );
    }
    return outcome;
  }

  /** After the commit. Never throws: the deletion stands, and the sweep finds a file that is still there. */
  private async removeObject(
    row: DocumentRecord,
    by: AuditActor,
    traceId: string,
    reason: DocumentDeleteReason = row.deleteReasonCode ?? "RETENTION",
  ): Promise<boolean> {
    try {
      const gone = await this.store.deleteKeyQuietly(row.objectKey, traceId);
      if (!gone) return false;
      // Only the call that marks the file writes the row: a sweep and a delete can both reach it.
      const marked = await this.documents.markObjectDeleted(
        row.id,
        this.clock.now(),
      );
      if (marked) {
        await this.auditor.objectDeleted(
          by,
          { documentId: row.id, reason },
          traceId,
        );
      }
      return true;
    } catch (error) {
      this.logger.error(
        {
          traceId,
          documentId: row.id,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "The file of a deleted upload could not be removed; the sweep will try again",
      );
      return false;
    }
  }
}
