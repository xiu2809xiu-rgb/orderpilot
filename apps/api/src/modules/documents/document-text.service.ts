import { Inject, Injectable, Logger } from "@nestjs/common";
import type { DocumentCounts, DocumentReason } from "@orderpilot/shared";
import { Database } from "../../database/database.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentClock } from "./document-clock.js";
import { DocumentQueue } from "./document-queue.js";
import { DocumentStore } from "./document-store.js";
import type { DocumentRecord } from "./document-types.js";
import { DocumentRepository, type RunEnd } from "./document.repository.js";
import { canMove } from "./domain/document-lifecycle.js";
import type { IndexedPage } from "./domain/text-layer.js";
import { TextLayerIndexer } from "./domain/text-layer-indexer.js";
import {
  PdfReaderProcess,
  ReaderFailedError,
} from "./reader/pdf-reader-process.js";

/** Under this many visible characters in all, a PDF has no text layer: it is a scan. */
export const NO_TEXT_LAYER_CHARS = 20;

/** What one run of the read job came to. */
export type RunOutcome =
  "skipped" | "read" | "unsupported" | "refused" | "failed";

/** The counts of what was read. Hidden is how many segments carry a hidden flag. */
export function countsOf(pages: readonly IndexedPage[]): DocumentCounts {
  const segments = pages.flatMap((page) => page.segments);
  return {
    pages: pages.length,
    segments: segments.length,
    characters: pages.reduce((sum, page) => sum + page.characters, 0),
    hidden: segments.filter((s) => s.flags.some((f) => f.flag === "hidden"))
      .length,
  };
}

/** Characters a person can see: those of the segments with no hidden flag. */
export function visibleCharactersOf(pages: readonly IndexedPage[]): number {
  return pages
    .flatMap((page) => page.segments)
    .filter((s) => !s.flags.some((f) => f.flag === "hidden"))
    .reduce((sum, s) => sum + s.text.length, 0);
}

/**
 * One run of the read job (ADR 0076): takes the document, opens the stored
 * file only when its uploader stated it is synthetic demo data, has the reader
 * process parse it, and ends the run in one of five ways. Every ending is one
 * transaction with its audit row, so a row never says EXTRACTING without its
 * pages. A read that finds text goes on to the fields job (ADR 0079), which is
 * added after the commit that stores the pages.
 *
 * A run that finds the row on another run, or no longer waiting, does nothing:
 * that is how a stale job, a duplicate and a retry stay harmless.
 */
@Injectable()
export class DocumentTextService {
  private readonly logger = new Logger(DocumentTextService.name);
  private readonly indexer = new TextLayerIndexer();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentStore) private readonly store: DocumentStore,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
    @Inject(Database) private readonly database: Database,
    @Inject(PdfReaderProcess) private readonly reader: PdfReaderProcess,
    @Inject(DocumentQueue) private readonly queue: DocumentQueue,
  ) {}

  async run(
    documentId: string,
    runNo: number,
    traceId: string,
  ): Promise<RunOutcome> {
    const waiting = await this.documents.findById(documentId);
    if (waiting?.runNo !== runNo || !canMove(waiting.status, "READING")) {
      return "skipped";
    }

    // A file its uploader did not state to be synthetic demo data is never
    // opened, whatever DATA_ORIGIN says: opening it is the first use of its
    // bytes. The fields job adds the server's own half of the rule (ADR 0079).
    if (!waiting.attested) {
      return this.end(waiting, traceId, "not_attested", "UNSUPPORTED");
    }

    const claimed = await this.documents.claimRun(
      documentId,
      runNo,
      this.clock.now(),
    );
    if (claimed === null) return "skipped";

    const bytes = await this.bytesOf(claimed, traceId);
    if (bytes === null)
      return this.end(claimed, traceId, "storage_error", "FAILED");

    let result;
    try {
      result = await this.reader.read(bytes);
    } catch (error) {
      const code: DocumentReason =
        error instanceof ReaderFailedError ? error.code : "reader_error";
      this.logger.warn(
        { traceId, documentId, runNo, code },
        "Reading a document ended without a result",
      );
      // A crash or an unusable answer on any run after a retry is taken to be
      // the file, not the machine, whatever ended the run before it (a retry
      // clears the earlier reason): it is refused and its stored copy goes,
      // instead of staying for the next retry. A timeout is not counted,
      // because the sweep gives the same code to a run whose process was lost.
      if (
        claimed.retryCount >= 1 &&
        (code === "crashed" || code === "bad_output")
      ) {
        return this.refuse(claimed, traceId, "unreadable", [code]);
      }
      return this.end(claimed, traceId, code, "FAILED");
    }

    if (result.kind === "refused") {
      return this.refuse(claimed, traceId, result.code, result.findings);
    }

    const pages = this.indexer.index(result.pages);
    if (visibleCharactersOf(pages) < NO_TEXT_LAYER_CHARS) {
      return this.end(claimed, traceId, "no_text_layer", "UNSUPPORTED");
    }
    return this.finishRead(claimed, traceId, pages);
  }

  private async bytesOf(
    document: DocumentRecord,
    traceId: string,
  ): Promise<Uint8Array | null> {
    try {
      return await this.store.read(document.objectKey);
    } catch (error) {
      this.logger.error(
        {
          traceId,
          documentId: document.id,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "A document object could not be read from storage",
      );
      return null;
    }
  }

  /** Ends a run with no pages: not read, or failed. */
  private async end(
    document: DocumentRecord,
    traceId: string,
    reasonCode: DocumentReason,
    status: "UNSUPPORTED" | "FAILED",
  ): Promise<RunOutcome> {
    const ended = await this.database.transaction(async () => {
      const done = await this.documents.endRun(
        document.id,
        document.runNo,
        this.endOf(status, reasonCode, traceId),
      );
      if (!done) return false;
      if (status === "FAILED") {
        await this.auditor.readFailed(document, reasonCode, traceId);
      } else {
        await this.auditor.notRead(document, reasonCode, traceId);
      }
      return true;
    });
    if (!ended) return "skipped";
    return status === "FAILED" ? "failed" : "unsupported";
  }

  private async refuse(
    document: DocumentRecord,
    traceId: string,
    reasonCode: DocumentReason,
    findings: readonly string[],
  ): Promise<RunOutcome> {
    const ended = await this.database.transaction(async () => {
      const done = await this.documents.endRun(
        document.id,
        document.runNo,
        this.endOf("REFUSED", reasonCode, traceId),
      );
      if (!done) return false;
      await this.auditor.refused(document, reasonCode, findings, traceId);
      return true;
    });
    if (!ended) return "skipped";
    // The refusal stands whether or not the object goes: a failed deletion is
    // retried by the sweep, which looks for refused rows that still have one.
    await this.deleteObject(document, traceId);
    return "refused";
  }

  /** Deletes the stored copy of a refused document and records that it is gone. */
  async deleteObject(
    document: DocumentRecord,
    traceId: string,
  ): Promise<boolean> {
    const deleted = await this.store.deleteKeyQuietly(
      document.objectKey,
      traceId,
    );
    if (!deleted) return false;
    await this.documents.markObjectDeleted(document.id, this.clock.now());
    await this.auditor.objectDeleted(document, traceId);
    return true;
  }

  private async finishRead(
    document: DocumentRecord,
    traceId: string,
    pages: readonly IndexedPage[],
  ): Promise<RunOutcome> {
    const counts = countsOf(pages);
    const ended = await this.database.transaction(async () => {
      // READING to EXTRACTING: READ is passed over (ADR 0079), and a late read finds the row moved.
      const done = await this.documents.endReading(
        document.id,
        document.runNo,
        {
          counts,
          traceId,
          now: this.clock.now(),
        },
      );
      if (!done) return false;
      await this.documents.insertPages(document.id, pages);
      await this.auditor.read(document, counts, traceId);
      return true;
    });
    if (!ended) return "skipped";
    // After the commit, so the job never runs before the pages exist. A job
    // that is not added leaves the row EXTRACTING and unclaimed: the sweep adds it.
    await this.queue.enqueueFields(document.id, document.runNo, traceId);
    return "read";
  }

  private endOf(
    status: RunEnd["status"],
    reasonCode: DocumentReason | null,
    traceId: string,
  ): RunEnd {
    return { status, reasonCode, traceId, now: this.clock.now() };
  }
}
