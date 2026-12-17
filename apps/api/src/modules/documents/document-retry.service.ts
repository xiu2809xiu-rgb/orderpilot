import { Inject, Injectable } from "@nestjs/common";
import { DOCUMENT_RETRIES_MAX, type DocumentView } from "@orderpilot/shared";
import { ConflictError, NotFoundError } from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentQueue } from "./document-queue.js";
import type { DocumentActor, DocumentRequest } from "./document-types.js";
import {
  DocumentAlreadyStoredError,
  DocumentRepository,
} from "./document.repository.js";
import { toView } from "./document-view.js";
import { canRetry } from "./domain/document-lifecycle.js";
import { isLive } from "./domain/document-erasure.js";
import { isInScope } from "./domain/document-scope.js";

/**
 * Reading a failed document again: a new run, started by the person who
 * uploaded it, at most three times a document. A document whose pages are
 * stored has its fields read again (back to EXTRACTING, the read times and
 * counts kept); one whose pages are not stored is read again from the start
 * (back to UPLOADED). A document in someone else's scope answers exactly as an
 * unknown id does.
 */
@Injectable()
export class DocumentRetryService {
  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
    @Inject(DocumentQueue) private readonly queue: DocumentQueue,
    @Inject(Database) private readonly database: Database,
  ) {}

  async retry(
    actor: DocumentActor,
    id: string,
    request: DocumentRequest,
  ): Promise<DocumentView> {
    const document = await this.documents.findById(id);
    if (document === null || !isLive(document) || !isInScope(document, actor)) {
      throw new NotFoundError("Document");
    }
    if (document.status !== "FAILED") {
      throw new ConflictError("Only a document that failed can be read again.");
    }
    if (!canRetry(document)) {
      throw new ConflictError(
        `A document can be read again ${String(DOCUMENT_RETRIES_MAX)} times, and this one has used them.`,
      );
    }
    // Whether the pages are stored is counts !== null, and nothing after the reading clears it.
    const fieldsOnly = document.counts !== null;
    let restarted;
    try {
      restarted = await this.database.transaction(async () => {
        const next = fieldsOnly
          ? await this.documents.restartFields(id)
          : await this.documents.restart(id);
        if (next !== null) await this.auditor.retried(actor, next, request);
        return next;
      });
    } catch (error) {
      if (error instanceof DocumentAlreadyStoredError) {
        // The same file was sent again since, and is being worked on.
        throw new ConflictError(
          "The same file is already being read as another document.",
        );
      }
      throw error;
    }
    // Two retries at once: the row moved under the second.
    if (restarted === null) {
      throw new ConflictError("This document is not waiting to be read again.");
    }
    if (fieldsOnly) {
      await this.queue.enqueueFields(
        restarted.id,
        restarted.runNo,
        request.traceId,
      );
    } else {
      await this.queue.enqueue(restarted.id, restarted.runNo, request.traceId);
    }
    return toView(restarted);
  }
}
