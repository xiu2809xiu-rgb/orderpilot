import { Inject, Injectable } from "@nestjs/common";
import type { DocumentFields } from "@orderpilot/shared";
import {
  ConflictError,
  DomainError,
  NotFoundError,
} from "../../common/domain-error.js";
import { OrderMasking } from "../orders/domain/order-masking.js";
import { DocumentAuditor } from "./document-auditor.js";
import {
  DocumentReviewAuditor,
  type ReviewRoute,
} from "./document-review-auditor.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import { classificationViewOf } from "./document-view.js";
import { DocumentRepository } from "./document.repository.js";
import { isLive } from "./domain/document-erasure.js";
import { isInScope } from "./domain/document-scope.js";
import { modelReadOf } from "./domain/review/model-read-list.js";
import { ReviewProjection } from "./domain/review/review-view.js";
import { servesFields } from "./domain/review/type-decision.js";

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
 *
 * `open` is the one gate of every route that shows or decides the fields: the
 * decisions of ADR 0084 call it too, so the price rule and the scope rule
 * are not copied anywhere.
 */
@Injectable()
export class DocumentFieldsReadService {
  private readonly masking = new OrderMasking();
  private readonly projection = new ReviewProjection();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
    @Inject(DocumentReviewAuditor)
    private readonly reviewAuditor: DocumentReviewAuditor,
  ) {}

  /**
   * The price rule, then the row and the scope. Refusals are audited, and none
   * is sampled: a role without prices, an id that is not there and someone
   * else's document each leave a row every time. The two 404s are one answer.
   */
  async open(
    actor: DocumentActor,
    id: string,
    request: DocumentRequest,
    route: ReviewRoute,
  ): Promise<DocumentRecord> {
    // Checked first, so an unknown id gets the same 403 and the answer says nothing about what exists.
    if (!this.masking.canSeeAmount(actor.role)) {
      if (route === "fields.read") {
        await this.auditor.fieldsRefused(actor, id, request);
      } else {
        await this.reviewAuditor.refused(
          actor,
          id,
          "price_masked",
          route,
          request,
        );
      }
      throw new DomainError("FORBIDDEN", "You do not have access to this.");
    }
    const document = await this.documents.findById(id);
    // A deleted upload is an unknown id: its tombstone answers nothing (ADR 0090).
    if (document === null || !isLive(document)) {
      await this.reviewAuditor.refused(actor, id, "not_found", route, request);
      throw new NotFoundError("Document");
    }
    if (!isInScope(document, actor)) {
      await this.reviewAuditor.refused(
        actor,
        id,
        "out_of_scope",
        route,
        request,
      );
      throw new NotFoundError("Document");
    }
    return document;
  }

  async fields(
    actor: DocumentActor,
    id: string,
    request: DocumentRequest,
  ): Promise<DocumentFields> {
    const document = await this.open(actor, id, request, "fields.read");
    const found = await this.fieldsOf(document);
    if (found === null) {
      throw new ConflictError(
        "The fields of this document have not been read.",
      );
    }
    return found;
  }

  /**
   * The stored fields of a document the caller has ALREADY opened through a
   * gate (this service's `open`, or Spark's own, which applies the same price
   * rule and scope). It checks nothing itself. Null while none are stored.
   */
  async fieldsOf(document: DocumentRecord): Promise<DocumentFields | null> {
    // The fields of a document whose type to act on is not the type they were
    // read as are not served: not to the page, not to a field route and not to
    // Spark. They stay stored, and come back when the type is changed back
    // (A-1, ADR 0095; A-2, ADR 0096).
    if (!servesFields(document)) return null;
    const extraction = await this.documents.extractionOf(document.id);
    if (extraction === null) return null;
    const modelRead = modelReadOf(await this.documents.pagesOf(document.id));
    return this.projection.fields(
      document,
      extraction,
      modelRead,
      classificationViewOf(document.classification),
    );
  }
}
