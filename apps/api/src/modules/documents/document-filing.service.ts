import { Inject, Injectable } from "@nestjs/common";
import { Database } from "../../database/database.js";
import { DocumentFilingRepository } from "./document-filing.repository.js";
import { DocumentPayeeRepository } from "./document-payee.repository.js";
import { DocumentRepository } from "./document.repository.js";
import { isLive } from "./domain/document-erasure.js";
import {
  DocumentFilingRecord,
  type FilingFacts,
} from "./domain/document-filing-record.js";

/** What one page of a rebuild did. `next` is the cursor for the following page, null at the end. */
export interface FilingPage {
  readonly scanned: number;
  readonly written: number;
  readonly next: string | null;
}

/**
 * The only writer of a document's filing (P-92, ADR 0109). A filing is derived
 * from the document's own rows and rebuilt here, never trusted: every code path
 * that changes a fact the filing holds calls `refresh` in the transaction that
 * changes it, so a filing can never disagree with the change that caused it.
 * It opens no transaction of its own, because joining the caller's is the whole
 * point: `Database` hands every call the open one.
 */
@Injectable()
export class DocumentFilingService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentFilingRepository)
    private readonly filings: DocumentFilingRepository,
    @Inject(DocumentPayeeRepository)
    private readonly payees: DocumentPayeeRepository,
  ) {}

  /**
   * Rebuilds the filing of a document from its rows. Takes the document's row
   * lock first (free when the caller holds it already, held to the end of the
   * transaction), so two changes to one document leave the filing of the later
   * one. A document that is gone or deleted has no filing.
   */
  async refresh(documentId: string): Promise<void> {
    const document = await this.documents.lock(documentId);
    await this.write(documentId, document);
  }

  /**
   * As `refresh`, without the document's lock. For the one caller that already
   * holds the order's lock: the order path takes the document first and the
   * order second, so taking a document's lock after the order's could deadlock
   * with an attach. A change racing it is repaired by the next refresh or by
   * the refile script.
   */
  async refreshWithoutLock(documentId: string): Promise<void> {
    await this.write(documentId, await this.documents.findById(documentId));
  }

  /** Removes the filing and its parts: a deleted upload keeps its tombstone and no filing. */
  async remove(documentId: string): Promise<void> {
    await this.filings.remove(documentId);
  }

  /**
   * Refreshes one page of live documents after `afterId`, each in its own
   * transaction, so a page never holds more than one document's lock. Safe to
   * run again: a row already right is not written.
   */
  async rebuildPage(afterId: string | null, size: number): Promise<FilingPage> {
    const ids = await this.filings.liveIdsAfter(afterId, size);
    let written = 0;
    for (const id of ids) {
      written += await this.database.transaction(async () => {
        const document = await this.documents.lock(id);
        return (await this.write(id, document)) ? 1 : 0;
      });
    }
    return {
      scanned: ids.length,
      written,
      next: ids.length === size ? (ids[ids.length - 1] ?? null) : null,
    };
  }

  private async write(
    documentId: string,
    document: Awaited<ReturnType<DocumentRepository["findById"]>>,
  ): Promise<boolean> {
    if (document === null || !isLive(document)) {
      return this.filings.remove(documentId);
    }
    const extraction = await this.documents.extractionOf(documentId);
    const facts: FilingFacts = {
      documentId,
      fileName: document.fileName,
      storedById: document.uploadedById,
      dedupeScope: document.dedupeScope,
      classifiedType: document.classification?.type ?? null,
      decidedType: document.classification?.decidedType ?? null,
      readAs: extraction?.readAs ?? null,
      fields: (extraction?.fields ?? []).map((field) => ({
        key: field.key,
        lineIndex: field.lineIndex,
        value: field.value,
        finalValue: field.finalValue,
        reviewStatus: field.reviewStatus,
      })),
      droppedLines: extraction?.droppedLines ?? [],
      madeOrderNo: document.orderNo,
      attachedOrderNo: await this.filings.attachedOrderOf(documentId),
      vendorName: (await this.payees.vendorOf(document))?.vendorName ?? null,
    };
    return this.filings.save(DocumentFilingRecord.of(facts));
  }
}
