import { createHash } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  DOCUMENT_FILE_MEDIA_TYPE,
  type DocumentFileMediaType,
} from "@orderpilot/shared";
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
import { isLive } from "./domain/document-erasure.js";
import { DocumentFileGate } from "./domain/document-file-gate.js";
import { isInScope } from "./domain/document-scope.js";

/** What the file route sends: the bytes, and the type and download name its sniffed kind decides. */
export interface ServedFile {
  readonly bytes: Uint8Array;
  readonly mediaType: DocumentFileMediaType;
  readonly downloadName: string;
}

const SERVED_KINDS = {
  pdf: { mediaType: DOCUMENT_FILE_MEDIA_TYPE, downloadName: "document.pdf" },
  png: { mediaType: "image/png", downloadName: "document.png" },
  jpeg: { mediaType: "image/jpeg", downloadName: "document.jpg" },
} as const;

/**
 * The stored PDF, PNG or JPEG of a document, for the browser to draw. The checks run in a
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
  ): Promise<ServedFile> {
    // A PDF carries prices. Checked first, so an unknown id gets the same 403 and the answer says nothing about what exists.
    if (!this.masking.canSeeAmount(actor.role)) {
      await this.auditor.fileRefused(actor, id, request);
      throw new DomainError("FORBIDDEN", "You do not have access to this.");
    }
    const document = await this.documents.findById(id);
    if (document === null || !isLive(document) || !isInScope(document, actor)) {
      throw new NotFoundError("Document");
    }
    if (!this.gate.canServe(document)) {
      throw new ConflictError("This document has not been read.");
    }
    // The type comes from the kind the server sniffed at upload, never from the
    // name or the request. A sheet is shown from its cells, so it is not served.
    const kind = kindOfObjectKey(document.objectKey);
    if (kind !== "pdf" && kind !== "png" && kind !== "jpeg") {
      throw new ConflictError("Only a PDF or a picture can be drawn.");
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
    return { bytes, ...SERVED_KINDS[kind] };
  }
}
