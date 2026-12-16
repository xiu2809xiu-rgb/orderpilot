import { createHash } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  ConflictError,
  DomainError,
  NotFoundError,
} from "../../common/domain-error.js";
import { OrderMasking } from "../orders/domain/order-masking.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentStore } from "./document-store.js";
import type { DocumentActor, DocumentRequest } from "./document-types.js";
import { DocumentRepository } from "./document.repository.js";
import { kindOfObjectKey } from "./domain/allowed-types.js";
import { DocumentFileGate } from "./domain/document-file-gate.js";
import { isInScope } from "./domain/document-scope.js";

/**
 * The stored PDF of a document, for the browser to draw. The checks run in a
 * fixed order, each one before the next costs anything: the price rule before
 * any database read, then the row and the scope, then the state, then the bytes.
 */
@Injectable()
export class DocumentFileService {
  private readonly logger = new Logger(DocumentFileService.name);
  private readonly masking = new OrderMasking();
  private readonly gate = new DocumentFileGate();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentStore) private readonly store: DocumentStore,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
  ) {}

  async serve(
    actor: DocumentActor,
    id: string,
    request: DocumentRequest,
  ): Promise<Uint8Array> {
    // A PDF carries prices. Checked first, so an unknown id gets the same 403 and the answer says nothing about what exists.
    if (!this.masking.canSeeAmount(actor.role)) {
      await this.auditor.fileRefused(actor, id, request);
      throw new DomainError("FORBIDDEN", "You do not have access to this.");
    }
    const document = await this.documents.findById(id);
    if (document === null || !isInScope(document, actor)) {
      throw new NotFoundError("Document");
    }
    if (!this.gate.canServe(document)) {
      throw new ConflictError("This document has not been read.");
    }
    // Only a PDF is drawn: the route answers as a PDF, and a sheet is shown from its cells.
    if (kindOfObjectKey(document.objectKey) !== "pdf") {
      throw new ConflictError("Only a PDF can be drawn.");
    }
    const bytes = await this.store.read(document.objectKey);
    if (bytes === null) {
      this.logger.error(
        {
          traceId: request.traceId,
          documentId: id,
          errorName: "MissingDocumentObject",
        },
        "A readable document has no stored object",
      );
      throw new NotFoundError("Document");
    }
    // The whole object is read (10 MiB at most), so a changed object is caught before one byte is sent.
    if (createHash("sha256").update(bytes).digest("hex") !== document.sha256) {
      this.logger.error(
        {
          traceId: request.traceId,
          documentId: id,
          errorName: "DocumentObjectChanged",
        },
        "A stored document no longer matches its SHA-256",
      );
      throw new NotFoundError("Document");
    }
    return bytes;
  }
}
