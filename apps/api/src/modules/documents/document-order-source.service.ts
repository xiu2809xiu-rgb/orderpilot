import { Inject, Injectable } from "@nestjs/common";
import {
  DOCUMENT_NON_BLOCKING_WARNINGS,
  documentStateOf,
  type AttachmentState,
  type ClassifiedDocumentType,
  type DocumentNonBlockingWarning,
  type DocumentStatus,
  type ReadableDocumentType,
} from "@orderpilot/shared";
import { DocumentFieldsReadService } from "./document-fields-read.service.js";
import { DocumentFilingService } from "./document-filing.service.js";
import { DocumentReviewAuditor } from "./document-review-auditor.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import { DocumentRepository } from "./document.repository.js";
import { isLive } from "./domain/document-erasure.js";
import { isInScope } from "./domain/document-scope.js";

/** The header fields an order is made from, as a person confirmed them. Null where there is no final value. */
export interface OrderSourceHeader {
  readonly customerName: string | null;
  readonly customerNumber: string | null;
  readonly poNumber: string | null;
  readonly poDate: string | null;
  readonly requiredDate: string | null;
  readonly currency: string | null;
  readonly paymentTerms: string | null;
  readonly incoterms: string | null;
}

/** One kept line of the PO, final values only. */
export interface OrderSourceLine {
  readonly lineIndex: number;
  readonly partNumber: string | null;
  readonly description: string | null;
  readonly quantity: string | null;
  readonly unitPrice: string | null;
  readonly amount: string | null;
}

/** What the order path needs to know about a document. Facts only: the orders side decides every refusal. */
export interface OrderSourceFacts {
  readonly documentId: string;
  readonly version: number;
  readonly status: DocumentStatus;
  /** The decided type, or CUSTOMER_PO for a document with no type row (as the confirm path treats it). */
  readonly documentType: ClassifiedDocumentType;
  /** The type the stored fields were read as, or null while none are stored. */
  readonly readAs: ReadableDocumentType | null;
  readonly sha256: string;
  readonly fileName: string;
  readonly confirmedAt: Date | null;
  readonly confirmedById: string | null;
  readonly orderNo: string | null;
  /** The non-blocking warnings the document holds. */
  readonly warnings: readonly DocumentNonBlockingWarning[];
  /** Empty (every value null, no lines) unless the document is a customer PO read as one. */
  readonly header: OrderSourceHeader;
  readonly lines: readonly OrderSourceLine[];
}

/** The state of the locked row that the order's transaction re-checks. */
export interface OrderClaim {
  readonly version: number;
  readonly status: DocumentStatus;
  readonly documentType: ClassifiedDocumentType;
  readonly readAs: ReadableDocumentType | null;
  readonly orderNo: string | null;
}

/** What an order's source read may ask: whether the document is still there and the viewer's own. */
export interface OrderSourceDescription {
  readonly exists: boolean;
  readonly mine: boolean;
  /** Only for the owner. */
  readonly fileName: string | null;
}

/** What an order's attachment list may ask of a document (#656): its state, and its name only for the owner. */
export interface AttachedDescription {
  readonly state: AttachmentState;
  readonly mine: boolean;
  /** Only for the owner of a live document. */
  readonly fileName: string | null;
}

const EMPTY_HEADER: OrderSourceHeader = {
  customerName: null,
  customerNumber: null,
  poNumber: null,
  poDate: null,
  requiredDate: null,
  currency: null,
  paymentTerms: null,
  incoterms: null,
};

/** The type to act on. A document with no type row was only ever read as a customer PO. */
function typeOf(document: DocumentRecord): ClassifiedDocumentType {
  return document.classification?.decidedType ?? "CUSTOMER_PO";
}

/**
 * The one door the orders module uses into a document (P-55, ADR 0099). The
 * orders module never reads the documents tables: it asks this service, which
 * applies the documents gate first (price rule, live, owner scope), and answers
 * facts only. Every refusal about the facts is the orders side's to make.
 *
 * The write methods run inside the order's transaction, so the order, the
 * document's order number and both audit rows commit or roll back together.
 */
@Injectable()
export class DocumentOrderSource {
  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentFieldsReadService)
    private readonly gate: DocumentFieldsReadService,
    @Inject(DocumentReviewAuditor)
    private readonly auditor: DocumentReviewAuditor,
    @Inject(DocumentFilingService)
    private readonly filing: DocumentFilingService,
  ) {}

  /**
   * The facts of a document, after the gate. The gate's 403 and 404 keep their
   * own audit rows. This is read before the lock: any change to a confirmed
   * document goes through Reopen, which moves its version, so the order path
   * re-checks the version under the lock (`claimForOrder`).
   */
  async forOrder(
    actor: DocumentActor,
    documentId: string,
    request: DocumentRequest,
  ): Promise<OrderSourceFacts> {
    const document = await this.gate.open(
      actor,
      documentId,
      request,
      "order.source",
    );
    const documentType = typeOf(document);
    const base = {
      documentId: document.id,
      version: document.version,
      status: document.status,
      documentType,
      readAs: document.readAs,
      sha256: document.sha256,
      fileName: document.fileName,
      confirmedAt: document.confirmedAt,
      confirmedById: document.confirmedById,
      orderNo: document.orderNo,
    };
    const none = { warnings: [], header: EMPTY_HEADER, lines: [] };
    // A document that is not a customer PO read as one hands over no value.
    if (documentType !== "CUSTOMER_PO" || document.readAs !== "CUSTOMER_PO") {
      return { ...base, ...none };
    }
    const extraction = await this.documents.extractionOf(document.id);
    if (extraction === null) return { ...base, ...none };

    const finals = new Map<string, string | null>();
    for (const field of extraction.fields) {
      const at = field.lineIndex === null ? "" : String(field.lineIndex);
      finals.set(`${field.key}|${at}`, field.finalValue);
    }
    const final = (key: string, lineIndex: number | null = null) =>
      finals.get(`${key}|${lineIndex === null ? "" : String(lineIndex)}`) ??
      null;

    const dropped = new Set(extraction.droppedLines);
    const indexes = new Set<number>();
    for (let line = 0; line < extraction.lineCount; line++) indexes.add(line);
    for (const field of extraction.fields) {
      if (field.lineIndex !== null) indexes.add(field.lineIndex);
    }
    const lines = [...indexes]
      .filter((index) => !dropped.has(index))
      .sort((a, b) => a - b)
      .map((lineIndex): OrderSourceLine => ({
        lineIndex,
        partNumber: final("lines.partNumber", lineIndex),
        description: final("lines.description", lineIndex),
        quantity: final("lines.quantity", lineIndex),
        unitPrice: final("lines.unitPrice", lineIndex),
        amount: final("lines.amount", lineIndex),
      }));
    return {
      ...base,
      warnings: DOCUMENT_NON_BLOCKING_WARNINGS.filter((warning) =>
        extraction.warnings.includes(warning),
      ),
      header: {
        customerName: final("customerName"),
        customerNumber: final("customerNumber"),
        poNumber: final("poNumber"),
        poDate: final("poDate"),
        requiredDate: final("requiredDate"),
        currency: final("currency"),
        paymentTerms: final("paymentTerms"),
        incoterms: final("incoterms"),
      },
      lines,
    };
  }

  /**
   * Takes the document row's lock and answers the row as it is under it. Run
   * it first in the order's transaction, before the record number is taken, so
   * a save, a void and a Reopen on one document always take turns in the same
   * order. Null when the document is gone or is not the actor's. It judges
   * nothing else: the orders side compares the version and the order number.
   */
  async claimForOrder(
    documentId: string,
    actor: DocumentActor,
  ): Promise<OrderClaim | null> {
    const locked = await this.documents.lock(documentId);
    if (locked === null || !isLive(locked) || !isInScope(locked, actor)) {
      return null;
    }
    return {
      version: locked.version,
      status: locked.status,
      documentType: typeOf(locked),
      readAs: locked.readAs,
      orderNo: locked.orderNo,
    };
  }

  /**
   * Records the order on the document, in the order's transaction, under the
   * lock `claimForOrder` took. True when it wrote: false means the document
   * already has an order (or is not confirmed), and nothing was written. A
   * retried Confirm with the old version then answers stale: accepted.
   */
  async markOrdered(
    documentId: string,
    orderNo: string,
    actor: DocumentActor,
    request: DocumentRequest,
  ): Promise<boolean> {
    const version = await this.documents.markOrdered(documentId, orderNo);
    if (version === null) return false;
    await this.filing.refresh(documentId);
    await this.auditor.documentOrdered(
      actor,
      { documentId, orderNo, documentVersion: version },
      request,
    );
    return true;
  }

  /**
   * First step of a void: takes the document's row lock and nothing else, so
   * the void's order is the document row, then the order row, then the audit
   * chain, the same as a save and an update. A document that is gone is not an
   * error here: the clear step then writes nothing.
   */
  async lockForRelease(documentId: string): Promise<void> {
    await this.documents.lock(documentId);
  }

  /**
   * Last step of a void, under the lock `lockForRelease` took and after the
   * order's guarded update held: opens the document again. Clears the order
   * number only when it still names this order (the clear is conditional), and
   * audits the release, which takes the audit chain. Not scoped: any person who
   * may void a draft releases its document. True when it wrote.
   */
  async releaseFromOrder(
    documentId: string,
    orderNo: string,
    actor: DocumentActor,
    request: DocumentRequest,
  ): Promise<boolean> {
    const version = await this.documents.clearOrder(documentId, orderNo);
    if (version === null) return false;
    await this.filing.refresh(documentId);
    await this.auditor.documentOrderReleased(
      actor,
      { documentId, orderNo, documentVersion: version },
      request,
    );
    return true;
  }

  /**
   * A file was attached to an order, in the attach transaction and under the
   * document's lock `claimForOrder` took: its filing now names the order.
   */
  async fileAttached(documentId: string): Promise<void> {
    await this.filing.refresh(documentId);
  }

  /**
   * A void freed the files attached to its order, in the void's transaction:
   * their filings name no order. No document lock is taken, because the void
   * holds the order's and the order path locks the document first.
   */
  async filesFreed(documentIds: readonly string[]): Promise<void> {
    for (const documentId of documentIds) {
      await this.filing.refreshWithoutLock(documentId);
    }
  }

  /**
   * For an order's source read: whether the document is still there and the
   * viewer's own, and its file name only if so. No field, value or file.
   */
  async describe(
    documentId: string,
    viewer: DocumentActor,
  ): Promise<OrderSourceDescription> {
    const document = await this.documents.findById(documentId);
    if (document === null || !isLive(document)) {
      return { exists: false, mine: false, fileName: null };
    }
    const mine = isInScope(document, viewer);
    return { exists: true, mine, fileName: mine ? document.fileName : null };
  }

  /**
   * For an order's attachment list: the state of the document as a person
   * sees it, and whether it is the viewer's own. A deleted or unknown document
   * is "removed" and never theirs. No field, value or file.
   */
  async describeAttached(
    documentId: string,
    viewer: DocumentActor,
  ): Promise<AttachedDescription> {
    const document = await this.documents.findById(documentId);
    if (document === null || !isLive(document)) {
      return { state: "removed", mine: false, fileName: null };
    }
    const mine = isInScope(document, viewer);
    return {
      state: documentStateOf(document.status) ?? "removed",
      mine,
      fileName: mine ? document.fileName : null,
    };
  }
}
