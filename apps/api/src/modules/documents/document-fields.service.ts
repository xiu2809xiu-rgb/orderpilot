import { Inject, Injectable, Logger } from "@nestjs/common";
import type { DocumentReason } from "@orderpilot/shared";
import { AppConfig } from "../../config/app-config.js";
import { Database } from "../../database/database.js";
import { LlmGateway } from "../ai/llm-gateway.js";
import {
  AiDestinationRefusedError,
  AiDailyLimitError,
  AiInvalidOutputError,
  AiProviderError,
  KEY_REFUSED_REASON,
} from "../ai/domain/ai-errors.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentClock } from "./document-clock.js";
import type { DocumentRecord } from "./document-types.js";
import { DocumentRepository, type FieldsEnd } from "./document.repository.js";
import { documentOriginOf } from "./domain/document-origin.js";
import { PoExtractionAssembler } from "./domain/extraction/po-extraction.js";
import { poAnswerFromWire } from "./domain/extraction/po-wire-schema.js";
import {
  EXTRACT_PO_FEATURE,
  EXTRACT_PO_PROMPT_VERSION,
  PoPromptRenderer,
  poExtractionCall,
} from "./domain/extraction/po-prompt.js";

/** What one run of the fields job came to. */
export type FieldsOutcome =
  "skipped" | "found" | "unsupported" | "blocked" | "failed" | "lost";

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
 * One run of the fields job (ADR 0079): claims the document, shows its stored
 * text to the AI gateway, has the rules of ADR 0078 judge the answer, and ends
 * the run in one of four ways. The claim is one conditional update, so a job
 * delivered twice calls the model once. The call is outside any transaction,
 * and the result is one transaction with its audit row, so a row never says
 * NEEDS_REVIEW without its fields.
 *
 * A run that finds the row on another run, or no longer EXTRACTING, does
 * nothing: that is how a stale job, a duplicate and a retry stay harmless.
 * Nothing here logs an answer, a prompt, a field or a file name.
 */
@Injectable()
export class DocumentFieldsService {
  private readonly logger = new Logger(DocumentFieldsService.name);
  private readonly renderer = new PoPromptRenderer();
  private readonly assembler = new PoExtractionAssembler();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
    @Inject(Database) private readonly database: Database,
    @Inject(LlmGateway) private readonly gateway: LlmGateway,
    @Inject(AppConfig) private readonly config: AppConfig,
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
    const origin = documentOriginOf(this.config.dataOrigin, document.attested);
    const pages = await this.documents.pagesOf(document.id);
    const rendered = this.renderer.render(pages);
    if (!rendered.ok) {
      const code = rendered.reason === "no_text" ? "no_text_layer" : "too_long";
      return this.stop(document, traceId, "UNSUPPORTED", code);
    }

    const answer = await this.gateway.generateObject(
      {
        feature: EXTRACT_PO_FEATURE,
        promptVersion: EXTRACT_PO_PROMPT_VERSION,
        classification: "confidential",
        origin,
        actor: null,
        traceId,
        documentId: document.id,
      },
      poExtractionCall(rendered.text),
    );

    const assembled = this.assembler.assemble(
      poAnswerFromWire(answer.object),
      pages,
    );
    if (!assembled.ok) {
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
        runNo: document.runNo,
        mock: answer.mock,
        model: answer.usage.model,
        promptVersion: EXTRACT_PO_PROMPT_VERSION,
        lineCount: assembled.lines,
        warnings: assembled.warnings,
        fields: assembled.fields,
      });
      await this.auditor.fieldsRead(document, traceId, {
        fields: assembled.fields.length,
        toCheck: assembled.fields.filter((field) => field.uncertain).length,
        lines: assembled.lines,
        mock: answer.mock,
        model: answer.usage.model,
        promptVersion: EXTRACT_PO_PROMPT_VERSION,
      });
      return true;
    });
    return stored ? "found" : "skipped";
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
