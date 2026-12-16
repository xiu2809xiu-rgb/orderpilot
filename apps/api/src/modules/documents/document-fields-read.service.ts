import { Inject, Injectable } from "@nestjs/common";
import type { DocumentFields } from "@orderpilot/shared";
import {
  ConflictError,
  DomainError,
  NotFoundError,
} from "../../common/domain-error.js";
import { OrderMasking } from "../orders/domain/order-masking.js";
import { DocumentAuditor } from "./document-auditor.js";
import type { DocumentActor, DocumentRequest } from "./document-types.js";
import { DocumentRepository } from "./document.repository.js";
import { isInScope } from "./domain/document-scope.js";

/**
 * The fields found on one document, for the review page. The checks run in a
 * fixed order, each before the next costs anything, as the file route's do
 * (ADR 0077): the price rule before any database read, then the row and the
 * scope, then whether any fields are stored.
 *
 * The fields carry prices, so the whole route is refused to a role that may
 * not see them. A field-by-field mask waits for the first screen that shows
 * such a role a document (P-37): today the route only ever answers the
 * uploader, in their own scope.
 */
@Injectable()
export class DocumentFieldsReadService {
  private readonly masking = new OrderMasking();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
  ) {}

  async fields(
    actor: DocumentActor,
    id: string,
    request: DocumentRequest,
  ): Promise<DocumentFields> {
    // Checked first, so an unknown id gets the same 403 and the answer says nothing about what exists.
    if (!this.masking.canSeeAmount(actor.role)) {
      await this.auditor.fieldsRefused(actor, id, request);
      throw new DomainError("FORBIDDEN", "You do not have access to this.");
    }
    const document = await this.documents.findById(id);
    if (document === null || !isInScope(document, actor)) {
      throw new NotFoundError("Document");
    }
    const extraction = await this.documents.extractionOf(id);
    if (extraction === null) {
      throw new ConflictError(
        "The fields of this document have not been read.",
      );
    }
    return {
      documentId: id,
      reader: {
        mock: extraction.mock,
        model: extraction.model,
        promptVersion: extraction.promptVersion,
        readAt: extraction.createdAt.toISOString(),
      },
      lines: extraction.lineCount,
      warnings: [...extraction.warnings],
      fields: [...extraction.fields],
    };
  }
}
