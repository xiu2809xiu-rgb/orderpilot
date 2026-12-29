import { Inject, Injectable, Logger } from "@nestjs/common";
import type { DocumentReason, ReadableDocumentType } from "@orderpilot/shared";
import { Database } from "../../database/database.js";
import {
  AiDestinationRefusedError,
  AiDailyLimitError,
  AiInvalidOutputError,
  AiProviderError,
  KEY_REFUSED_REASON,
} from "../ai/domain/ai-errors.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentClock } from "./document-clock.js";
import { DocumentFilingService } from "./document-filing.service.js";
import type { DocumentRecord } from "./document-types.js";
import { DocumentFieldsReader } from "./document-fields-reader.js";
import { DocumentTypeReader, type TypeRead } from "./document-type-reader.js";
import { DocumentRepository, type FieldsEnd } from "./document.repository.js";
import { PoPromptRenderer } from "./domain/extraction/po-prompt.js";
import { readerOf } from "./domain/extraction/type-routing.js";

/** What one run of the fields job came to. */
export type FieldsOutcome =
  "skipped" | "found" | "typed" | "unsupported" | "blocked" | "failed" | "lost";

/** The code a failed AI call is ended with: what the person is told, and whether trying again can help. */
function failureCodeOf(error: unknown): DocumentReason | null {
  if (error instanceof AiDailyLimitError) return "ai_daily_limit";
  if (error instanceof AiInvalidOutputError) return "ai_bad_answer";
  if (error instanceof AiProviderError) {
    if (error.reasonCode === KEY_REFUSED_REASON) return "ai_key_refused";
    return error.outcome === "timeout" ? "ai_timed_out" : "ai_unavailable";
  }
  return null;
}

/**
 * One run of the fields job (ADR 0079, ADR 0095, ADR 0096): claims the
 * document, asks the AI gateway what kind of document its stored text is, and
 * goes on to a reader only for a customer PO whose evidence holds or for a
 * type a person has decided and that is read now (a PI, an invoice or a
 * packing list wait for that decision). Under the one claim it makes at most
 * two model calls, each outside any transaction, the type first and stored
 * before the second. The
 * rules of ADR 0078 judge each answer. The claim is one conditional update, so
 * a job delivered twice calls the model once, and each result is one
 * transaction with its audit row, so a row never says NEEDS_REVIEW without its
 * fields or its type.
 *
 * A run that finds the row on another run, or no longer EXTRACTING, does
 * nothing: that is how a stale job, a duplicate and a retry stay harmless.
 * Nothing here logs an answer, a prompt, a field or a file name.
 */
@Injectable()
export class DocumentFieldsService {
  private readonly logger = new Logger(DocumentFieldsService.name);
  private readonly renderer = new PoPromptRenderer();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
    @Inject(Database) private readonly database: Database,
    @Inject(DocumentTypeReader) private readonly typeReader: DocumentTypeReader,
    @Inject(DocumentFieldsReader)
    private readonly fieldsReader: DocumentFieldsReader,
    @Inject(DocumentFilingService)
    private readonly filing: DocumentFilingService,
  ) {}

  async run(
    documentId: string,
    runNo: number,
    traceId: string,
  ): Promise<FieldsOutcome> {
    const waiting = await this.documents.findById(documentId);
    if (waiting?.runNo !== runNo || waiting.status !== "EXTRACTING") {
      return "skipped";
    }
    const claimed = await this.documents.claimFields(
      documentId,
      runNo,
      this.clock.now(),
    );
    if (claimed === null) return "skipped";

    try {
      return await this.read(claimed, traceId);
    } catch (error) {
      return this.endAfterError(claimed, traceId, error);
    }
  }

  /** How a run that threw ends: a refusal is a block, a known AI failure has its code, anything else is ours. */
  private async endAfterError(
    document: DocumentRecord,
    traceId: string,
    error: unknown,
  ): Promise<FieldsOutcome> {
    const known = failureCodeOf(error);
    if (known === null && !(error instanceof AiDestinationRefusedError)) {
      // The class only: a message may quote a page or an answer.
      this.logger.error(
        {
          traceId,
          documentId: document.id,
          runNo: document.runNo,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "Reading the fields of a document failed",
      );
    }
    try {
      if (error instanceof AiDestinationRefusedError) {
        return await this.stop(
          document,
          traceId,
          "BLOCKED_BY_POLICY",
          "ai_not_allowed",
        );
      }
      return await this.stop(
        document,
        traceId,
        "FAILED",
        known ?? "fields_error",
      );
    } catch (endError) {
      // The row stays EXTRACTING and claimed: the sweep ends it once its limit has passed.
      this.logger.error(
        {
          traceId,
          documentId: document.id,
          runNo: document.runNo,
          errorName: endError instanceof Error ? endError.name : "NonError",
        },
        "The end of a fields run could not be written; the sweep will end it",
      );
      return "lost";
    }
  }

  /** The run after the claim. Throws what the AI gateway throws, and anything else that goes wrong. */
  private async read(
    document: DocumentRecord,
    traceId: string,
  ): Promise<FieldsOutcome> {
    const pages = await this.documents.pagesOf(document.id);
    const rendered = this.renderer.render(pages);
    if (!rendered.ok) {
      const code = rendered.reason === "no_text" ? "no_text_layer" : "too_long";
      return this.stop(document, traceId, "UNSUPPORTED", code);
    }

    const next = await this.typeStep(document, rendered.text, pages, traceId);
    if (typeof next !== "object") return next;

    const read = await this.fieldsReader.read(
      document,
      next.readAs,
      rendered.text,
      pages,
      traceId,
    );
    if (!read.ok) {
      return this.stop(document, traceId, "UNSUPPORTED", "too_many_lines");
    }
    const now = this.clock.now();
    const stored = await this.database.transaction(async () => {
      const done = await this.documents.endFields(document.id, document.runNo, {
        status: "NEEDS_REVIEW",
        reasonCode: null,
        traceId,
        now,
      });
      // The row moved on while the model answered (the sweep, or a retry): write nothing.
      if (!done) return false;
      await this.documents.insertExtraction(document.id, {
        readAs: read.readAs,
        runNo: document.runNo,
        mock: read.mock,
        model: read.model,
        promptVersion: read.promptVersion,
        lineCount: read.lines,
        warnings: read.warnings,
        fields: read.fields,
      });
      await this.filing.refresh(document.id);
      await this.auditor.fieldsRead(document, traceId, {
        readAs: read.readAs,
        fields: read.fields.length,
        toCheck: read.fields.filter((field) => field.uncertain).length,
        lines: read.lines,
        mock: read.mock,
        model: read.model,
        promptVersion: read.promptVersion,
      });
      return true;
    });
    return stored ? "found" : "skipped";
  }

  /**
   * The first call of the run. Answers the type to read as when a reader runs
   * next, and otherwise how the run ended. A type stored by an earlier run of
   * this document is not asked for again: a retry after a failed field call
   * pays only for the fields, and a person's decision has its type stored.
   */
  private async typeStep(
    document: DocumentRecord,
    renderedText: string,
    pages: Awaited<ReturnType<DocumentRepository["pagesOf"]>>,
    traceId: string,
  ): Promise<{ readonly readAs: ReadableDocumentType } | FieldsOutcome> {
    const stored = document.classification;
    if (stored !== null) {
      // A draft is judged again by today's rules, so a row stored under older
      // rules, or one whose field call failed, is never trusted on its own. A
      // type that does not go on rests at review, with no new call.
      const readAs = readerOf(stored);
      if (readAs === null) {
        const done = await this.documents.endFields(
          document.id,
          document.runNo,
          {
            status: "NEEDS_REVIEW",
            reasonCode: null,
            traceId,
            now: this.clock.now(),
          },
        );
        return done ? "typed" : "skipped";
      }
      return { readAs };
    }
    const read = await this.typeReader.read(
      document,
      renderedText,
      pages,
      traceId,
    );
    const readAs = readerOf({
      type: read.scored.type,
      confidence: read.scored.confidence,
      reasons: read.scored.reasons,
      unknownReasons: false,
      decidedType: null,
    });
    const goes = readAs !== null;
    const written = await this.database.transaction(async () => {
      if (goes) {
        // The row's lock, so that the claim and the run are checked as they are now.
        const now = await this.documents.lock(document.id);
        if (!this.stillOnThisRun(now, document)) return false;
      } else {
        const done = await this.documents.endFields(
          document.id,
          document.runNo,
          {
            status: "NEEDS_REVIEW",
            reasonCode: null,
            traceId,
            now: this.clock.now(),
          },
        );
        if (!done) return false;
      }
      await this.writeType(document, traceId, read, goes);
      return true;
    });
    if (!written) return "skipped";
    return readAs === null ? "typed" : { readAs };
  }

  private stillOnThisRun(
    now: DocumentRecord | null,
    claimed: DocumentRecord,
  ): boolean {
    return (
      now !== null &&
      now.runNo === claimed.runNo &&
      now.status === "EXTRACTING" &&
      now.fieldsStartedAt !== null
    );
  }

  private async writeType(
    document: DocumentRecord,
    traceId: string,
    read: TypeRead,
    fieldsNext: boolean,
  ): Promise<void> {
    const { scored } = read;
    await this.documents.insertClassification(document.id, {
      runNo: document.runNo,
      mock: read.mock,
      model: read.model,
      promptVersion: read.promptVersion,
      type: scored.type,
      certainty: scored.certainty,
      confidence: scored.confidence,
      reasons: scored.reasons,
      evidence: scored.evidence,
      segmentIds: scored.segmentIds,
      page: scored.page,
      box: scored.box,
    });
    await this.filing.refresh(document.id);
    await this.auditor.classified(document, traceId, {
      type: scored.type,
      certainty: scored.certainty,
      confidence: scored.confidence,
      uncertain: scored.uncertain,
      reasons: scored.reasons,
      evidence: scored.evidence,
      fieldsNext,
      mock: read.mock,
      model: read.model,
      promptVersion: read.promptVersion,
    });
  }

  /**
   * Ends the run on a stop: the row, and its audit row, in one transaction.
   * If this write fails too, nothing is changed and the sweep ends the run.
   */
  private async stop(
    document: DocumentRecord,
    traceId: string,
    status: FieldsEnd["status"],
    reasonCode: DocumentReason,
  ): Promise<FieldsOutcome> {
    const ended = await this.database.transaction(async () => {
      const done = await this.documents.endFields(document.id, document.runNo, {
        status,
        reasonCode,
        traceId,
        now: this.clock.now(),
      });
      if (!done) return false;
      if (status === "FAILED") {
        await this.auditor.readFailed(document, reasonCode, traceId);
      } else if (status === "BLOCKED_BY_POLICY") {
        await this.auditor.aiBlocked(document, reasonCode, traceId);
      } else {
        await this.auditor.notRead(document, reasonCode, traceId);
      }
      return true;
    });
    if (!ended) return "skipped";
    if (status === "FAILED") return "failed";
    return status === "BLOCKED_BY_POLICY" ? "blocked" : "unsupported";
  }
}
