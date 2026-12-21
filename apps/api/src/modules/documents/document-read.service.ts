import { Inject, Injectable } from "@nestjs/common";
import {
  LISTED_DOCUMENT_STATUSES,
  statusesInState,
  type DocumentListQuery,
  type DocumentListRow,
  type DocumentPages,
  type DocumentView,
} from "@orderpilot/shared";
import type { Page } from "../../common/repository.js";
import { ConflictError, NotFoundError } from "../../common/domain-error.js";
import { toListRow, toView } from "./document-view.js";
import type { DocumentActor } from "./document-types.js";
import { DocumentRepository } from "./document.repository.js";
import { isLive } from "./domain/document-erasure.js";
import { dedupeScopeOf, isInScope } from "./domain/document-scope.js";

/** Reading the person's own documents back: one, its pages, or a page of all of them. */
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
   * A page of the caller's own documents: the read rule of `read` for every
   * row at once, the same scope string and the same tombstone rule (a DELETED
   * status is never in the statuses asked for).
   */
  async list(
    actor: DocumentActor,
    query: DocumentListQuery,
  ): Promise<Page<DocumentListRow>> {
    const { rows, total } = await this.documents.pageInScope(
      dedupeScopeOf(actor),
      query.state === undefined
        ? LISTED_DOCUMENT_STATUSES
        : statusesInState(query.state),
      query,
    );
    return {
      items: rows.map(toListRow),
      meta: { page: query.page, pageSize: query.pageSize, total },
    };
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
