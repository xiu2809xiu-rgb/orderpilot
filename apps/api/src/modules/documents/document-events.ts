import { Inject, Injectable } from "@nestjs/common";
import { EventPublisher } from "../../events/event-publisher.js";
import type { EventSubject } from "../../events/event-types.js";
import { DocumentFilingRepository } from "./document-filing.repository.js";
import { DocumentPayeeRepository } from "./document-payee.repository.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import { DocumentRepository } from "./document.repository.js";
import {
  ConfirmedDocument,
  decidedTypeOf,
} from "./domain/confirmed-document.js";

const subjectOf = (documentId: string): EventSubject => ({
  type: "document",
  id: documentId,
});

/**
 * Tells the other areas what happened to a document (P-15, ADR 0111). Each
 * method runs in the transaction of the change, and all but `beforeErase`
 * under the document's lock, so the event and the change commit or roll back
 * together.
 */
@Injectable()
export class DocumentEvents {
  private readonly confirmedDocument = new ConfirmedDocument();

  constructor(
    @Inject(EventPublisher) private readonly events: EventPublisher,
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentFilingRepository)
    private readonly filings: DocumentFilingRepository,
    @Inject(DocumentPayeeRepository)
    private readonly payees: DocumentPayeeRepository,
  ) {}

  /** `document` is the row as the confirm left it. `hasFields` is false for a type whose fields nobody reads yet. */
  async confirmed(
    actor: DocumentActor,
    document: DocumentRecord,
    hasFields: boolean,
    request: DocumentRequest,
  ): Promise<void> {
    const values = hasFields
      ? await this.documents.extractionOf(document.id)
      : null;
    if (hasFields && values === null) {
      throw new RangeError("The fields of a confirmed document vanished.");
    }
    const data = this.confirmedDocument.dataOf({
      document,
      orderNo: await this.orderOf(document),
      vendorNo: (await this.payees.vendorOf(document))?.vendorNo ?? null,
      values,
    });
    await this.events.publish({
      name: "document.confirmed",
      subject: subjectOf(document.id),
      revision: data.documentVersion,
      data,
      occurredAt: new Date(data.confirmedAt),
      actorUserId: actor.userId,
      traceId: request.traceId,
    });
  }

  /** `document` is the row just before it was reopened: its version is the one whose results are stale now. */
  async reopened(
    actor: DocumentActor,
    document: DocumentRecord,
    at: Date,
    request: DocumentRequest,
  ): Promise<void> {
    await this.events.publish({
      name: "document.reopened",
      subject: subjectOf(document.id),
      revision: document.version,
      data: {
        documentId: document.id,
        documentType: decidedTypeOf(document),
        documentVersion: document.version,
        orderNo: await this.orderOf(document),
        reopenedAt: at.toISOString(),
        reopenedById: actor.userId,
      },
      occurredAt: at,
      actorUserId: actor.userId,
      traceId: request.traceId,
    });
  }

  /** First step of an erase, before the document's lock: a handler at work on its values finishes, and may still take that lock. */
  async beforeErase(documentId: string): Promise<void> {
    await this.events.waitForHandlers(
      "document.confirmed",
      subjectOf(documentId),
    );
  }

  /**
   * The content of a document is being erased: the events that hold its values
   * go with it. `document.reopened` holds none, and stays.
   */
  async erased(documentId: string): Promise<void> {
    await this.events.forget("document.confirmed", subjectOf(documentId));
  }

  private async orderOf(document: DocumentRecord): Promise<string | null> {
    return (
      document.orderNo ?? (await this.filings.attachedOrderOf(document.id))
    );
  }
}
