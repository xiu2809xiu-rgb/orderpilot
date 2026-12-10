import { Inject, Injectable } from "@nestjs/common";
import type { DocumentView } from "@orderpilot/shared";
import { NotFoundError } from "../../common/domain-error.js";
import { toView } from "./document-view.js";
import type { DocumentActor } from "./document-types.js";
import { DocumentRepository } from "./document.repository.js";
import { isInScope } from "./domain/document-scope.js";

/** Reading one document back: the uploader's own, or, in a demo, the same sign-in's. */
@Injectable()
export class DocumentReadService {
  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
  ) {}

  /** A document that is someone else's answers exactly as an unknown id does. */
  async read(actor: DocumentActor, id: string): Promise<DocumentView> {
    const document = await this.documents.findById(id);
    if (document === null || !isInScope(document, actor)) {
      throw new NotFoundError("Document");
    }
    return toView(document);
  }
}
