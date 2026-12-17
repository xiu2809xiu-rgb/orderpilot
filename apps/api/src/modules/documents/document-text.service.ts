import { Inject, Injectable, Logger } from "@nestjs/common";
import type { DocumentCounts, DocumentReason } from "@orderpilot/shared";
import { AppConfig } from "../../config/app-config.js";
import { Database } from "../../database/database.js";
import { LlmGateway } from "../ai/llm-gateway.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentClock } from "./document-clock.js";
import { DocumentQueue } from "./document-queue.js";
import { DocumentStore } from "./document-store.js";
import type { DocumentRecord } from "./document-types.js";
import { DocumentRepository, type RunEnd } from "./document.repository.js";
import { kindOfObjectKey } from "./domain/allowed-types.js";
import { canMove } from "./domain/document-lifecycle.js";
import { GridIndexer } from "./domain/grid-layer.js";
import type { IndexedPage, RawPage } from "./domain/text-layer.js";
import { TextLayerIndexer } from "./domain/text-layer-indexer.js";
import {
  PdfReaderProcess,
  ReaderFailedError,
} from "./reader/pdf-reader-process.js";
import { SheetReaderProcess } from "./reader/sheet-reader-process.js";

/** Under this many visible characters in all, a PDF has no text layer: it is a scan. */
export const NO_TEXT_LAYER_CHARS = 20;

/**
 * The pages of a PDF that a vision model is to read: fewer than
 * NO_TEXT_LAYER_CHARS visible characters and a picture painted on the page,
 * one pdf.js left out for its size included. A page with no picture and
 * little text is blank and is never sent, and a page with a text layer is read
 * from its text. Page numbers, counting from 1.
 */
export function scanPageNumbersOf(
  raw: readonly RawPage[],
  indexed: readonly IndexedPage[],
): number[] {
  const visible = new Map(
    indexed.map((page) => [page.pageNo, visibleCharactersOf([page])]),
  );
  return raw
    .filter(
      (page) =>
        (page.images ?? 0) > 0 &&
        (visible.get(page.pageNo) ?? 0) < NO_TEXT_LAYER_CHARS,
    )
    .map((page) => page.pageNo);
}

/** A PNG or JPEG is one picture, and so one page. */
const PICTURES_PER_IMAGE = 1;

/** What one run of the read job came to. */
export type RunOutcome =
  "skipped" | "read" | "queued" | "unsupported" | "refused" | "failed";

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
  private readonly grids = new GridIndexer();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentStore) private readonly store: DocumentStore,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
    @Inject(Database) private readonly database: Database,
    @Inject(PdfReaderProcess) private readonly reader: PdfReaderProcess,
    @Inject(SheetReaderProcess) private readonly sheets: SheetReaderProcess,
    @Inject(DocumentQueue) private readonly queue: DocumentQueue,
    @Inject(LlmGateway) private readonly gateway: LlmGateway,
    @Inject(AppConfig) private readonly config: AppConfig,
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

    // A photo or a scan has no text a program can read without a vision
    // model. With the mock it stays stored, and is never opened (ADR 0082).
    // With a provider that can look at it, the vision job reads it (ADR 0085).
    const kind = kindOfObjectKey(waiting.objectKey);
    if (kind === "png" || kind === "jpeg") {
      if (!this.gateway.readsPictures) {
        return this.end(waiting, traceId, "needs_vision", "UNSUPPORTED");
      }
      return this.queueVision(waiting, traceId);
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

    if (kind === "xlsx" || kind === "csv") {
      return this.readSheets(claimed, traceId, kind, bytes);
    }

    let result;
    try {
      result = await this.reader.read(bytes);
    } catch (error) {
      return this.readerEnded(claimed, traceId, error);
    }

    if (result.kind === "refused") {
      return this.refuse(claimed, traceId, result.code, result.findings);
    }

    const pages = this.indexer.index(result.pages);
    // Only a provider that can look at a picture has any use for a scan page.
    const scanNos = this.gateway.readsPictures
      ? scanPageNumbersOf(result.pages, pages)
      : [];
    if (scanNos.length > 0) {
      return this.queueScanPages(claimed, traceId, result.pages, scanNos);
    }
    if (visibleCharactersOf(pages) < NO_TEXT_LAYER_CHARS) {
      return this.end(claimed, traceId, "no_text_layer", "UNSUPPORTED");
    }
    return this.finishRead(claimed, traceId, pages);
  }

  /**
   * A picture: the run is claimed, marked as a vision run (one picture), and
   * the vision job is added after the commit. The picture is not opened here:
   * its own child process does that, so a picture too large is refused there.
   * A job that is not added leaves the row READING and queued but unclaimed:
   * the sweep adds it again.
   */
  private async queueVision(
    waiting: DocumentRecord,
    traceId: string,
  ): Promise<RunOutcome> {
    const claimed = await this.documents.claimRun(
      waiting.id,
      waiting.runNo,
      this.clock.now(),
    );
    if (claimed === null) return "skipped";
    const queued = await this.documents.queueVision(
      claimed.id,
      claimed.runNo,
      PICTURES_PER_IMAGE,
      this.clock.now(),
    );
    if (!queued) return "skipped";
    await this.queue.enqueueVision(claimed.id, claimed.runNo, traceId);
    return "queued";
  }

  /**
   * A PDF with scan pages (ADR 0085): the pages that have a text layer, and
   * the blank ones, are stored now from their text, so that a mixed PDF pays
   * only for its scan pages. The row is then marked as a vision run, and the
   * vision job is added after the commit. A PDF with more scan pages than the
   * cap ends UNSUPPORTED, and is never cut: nothing is stored for it.
   */
  private async queueScanPages(
    claimed: DocumentRecord,
    traceId: string,
    raw: readonly RawPage[],
    scanNos: readonly number[],
  ): Promise<RunOutcome> {
    if (scanNos.length > this.config.documents.vision.maxPages) {
      return this.end(claimed, traceId, "scan_too_long", "UNSUPPORTED");
    }
    const scans = new Set(scanNos);
    // Indexed on their own, so that their segment ids run on without a gap:
    // the vision job numbers the lines it reads after the last of them.
    const textPages = this.indexer.index(
      raw.filter((page) => !scans.has(page.pageNo)),
    );
    const queued = await this.database.transaction(async () => {
      // The row's lock first: an upload deleted while the file was read must get no pages (ADR 0090).
      const row = await this.documents.lock(claimed.id);
      if (row?.runNo !== claimed.runNo || row.status !== "READING") {
        return false;
      }
      // A retry finds the pages it stored before: they stay, and are not stored twice.
      const stored = new Set(
        (await this.documents.pagesOf(claimed.id)).map((page) => page.pageNo),
      );
      const fresh = textPages.filter((page) => !stored.has(page.pageNo));
      if (fresh.length > 0) await this.documents.insertPages(claimed.id, fresh);
      return this.documents.queueVision(
        claimed.id,
        claimed.runNo,
        scanNos.length,
        this.clock.now(),
      );
    });
    if (!queued) return "skipped";
    await this.queue.enqueueVision(claimed.id, claimed.runNo, traceId);
    return "queued";
  }

  /** A spreadsheet or CSV: each sheet becomes a page and each non-empty cell a segment (ADR 0082). */
  private async readSheets(
    claimed: DocumentRecord,
    traceId: string,
    kind: "xlsx" | "csv",
    bytes: Uint8Array,
  ): Promise<RunOutcome> {
    let result;
    try {
      result = await this.sheets.read(kind, bytes);
    } catch (error) {
      return this.readerEnded(claimed, traceId, error);
    }
    if (result.kind === "refused") {
      return this.refuse(claimed, traceId, result.code, []);
    }
    const pages = this.grids.index(result.pages);
    if (visibleCharactersOf(pages) === 0) {
      return this.end(claimed, traceId, "no_cells", "UNSUPPORTED");
    }
    return this.finishRead(claimed, traceId, pages);
  }

  /** A reader that gave no answer: a failure, or after a retry a file taken to be unreadable. */
  private async readerEnded(
    claimed: DocumentRecord,
    traceId: string,
    error: unknown,
  ): Promise<RunOutcome> {
    const code: DocumentReason =
      error instanceof ReaderFailedError ? error.code : "reader_error";
    this.logger.warn(
      {
        traceId,
        documentId: claimed.id,
        runNo: claimed.runNo,
        code,
      },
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
