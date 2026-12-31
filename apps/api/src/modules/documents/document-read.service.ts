import { Inject, Injectable } from "@nestjs/common";
import type { DocumentPages, DocumentView } from "@orderpilot/shared";
import { ConflictError, NotFoundError } from "../../common/domain-error.js";
import { toView } from "./document-view.js";
import type { DocumentActor } from "./document-types.js";
import { DocumentRepository } from "./document.repository.js";
import { isLive } from "./domain/document-erasure.js";
import { isInScope } from "./domain/document-scope.js";

/** Reading one of the person's own documents back, or its pages. The list of them is DocumentCabinetService. */
@Injectable()
export class DocumentReadService {
  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
  ) {}

  /** A document that is someone else's answers exactly as an unknown id does. */
  async read(actor: DocumentActor, id: string): Promise<DocumentView> {
    const document = await this.documents.findById(id);
    if (document === null || !isLive(document) || !isInScope(document, actor)) {
      throw new NotFoundError("Document");
    }
    return toView(document);
  }

  /**
   * The pages of a read document: each page's size, and for each segment its
   * id, box, size and flags. Never the text: the page is for drawing, and the
   * words stay on the server until a step that needs them asks.
   */
  async pages(actor: DocumentActor, id: string): Promise<DocumentPages> {
    const document = await this.documents.findById(id);
    if (document === null || !isLive(document) || !isInScope(document, actor)) {
      throw new NotFoundError("Document");
    }
    if (document.counts === null) {
      throw new ConflictError("This document has not been read.");
    }
    const pages = await this.documents.pagesOf(id);
    return {
      documentId: id,
      pages: pages.map((page) => ({
        pageNo: page.pageNo,
        widthPt: page.widthPt,
        heightPt: page.heightPt,
        rotation: page.rotation,
        readBy: page.readBy,
        segments: page.segments.map(
          ({ id: segmentId, row, box, fontSize, flags }) => ({
            id: segmentId,
            row,
            box: [...box],
            fontSize,
            flags: flags.map((flag) => ({ ...flag })),
          }),
        ),
      })),
    };
  }
}
