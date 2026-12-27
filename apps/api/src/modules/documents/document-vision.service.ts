import { Inject, Injectable, Logger } from "@nestjs/common";
import type { DocumentReason } from "@orderpilot/shared";
import { AppConfig } from "../../config/app-config.js";
import { Database } from "../../database/database.js";
import {
  AiDestinationRefusedError,
  AiDailyLimitError,
  AiInvalidOutputError,
  AiProviderError,
} from "../ai/domain/ai-errors.js";
import { LlmGateway } from "../ai/llm-gateway.js";
import { DocumentAuditor } from "./document-auditor.js";
import { DocumentClock } from "./document-clock.js";
import { DocumentQueue } from "./document-queue.js";
import { DocumentStore } from "./document-store.js";
import type { DocumentRecord } from "./document-types.js";
import {
  DocumentRepository,
  type RunEnd,
  type StoredPage,
} from "./document.repository.js";
import { DocumentTextService, countsOf } from "./document-text.service.js";
import { kindOfObjectKey } from "./domain/allowed-types.js";
import { documentOriginOf } from "./domain/document-origin.js";
import { sensitivityOf } from "./domain/document-sensitivity.js";
import {
  PageReadAssembler,
  type AssembledPage,
} from "./domain/extraction/page-read-assembler.js";
import {
  READ_PAGE_FEATURE,
  READ_PAGE_PROMPT_VERSION,
  readPageCall,
} from "./domain/extraction/read-page-prompt.js";
import { tierOf } from "./reader/model-image-sizer.mjs";
import type { PageImage } from "./reader/page-image-messages.js";
import { PageImageProcess } from "./reader/page-image-process.js";
import { ReaderFailedError } from "./reader/pdf-reader-process.js";

/** What one run of the vision job came to. */
export type VisionOutcome =
  | "skipped"
  | "read"
  | "unsupported"
  | "refused"
  | "blocked"
  | "failed"
  | "lost";

/** How many times a page is asked for when the assembler refuses the answer: once, and once more. */
const ASKS_PER_PAGE = 2;

/** The code a failed AI call is ended with, or null when the failure is not a known one. */
function failureCodeOf(error: unknown): DocumentReason | null {
  if (error instanceof AiDailyLimitError) return "ai_daily_limit";
  if (error instanceof AiInvalidOutputError) return "ai_bad_answer";
  if (error instanceof AiProviderError) {
    return error.outcome === "timeout" ? "ai_timed_out" : "ai_unavailable";
  }
  return null;
}

/** The highest segment number stored on any page: ids are s1, s2 and so on across the document. */
function highestSegmentNo(pages: readonly StoredPage[]): number {
  let highest = 0;
  for (const page of pages) {
    for (const segment of page.segments) {
      const number = Number(/^s(\d+)$/.exec(segment.id)?.[1] ?? 0);
      if (number > highest) highest = number;
    }
  }
  return highest;
}

/**
 * The pages a run is to read, in order. A run keeps no list of them: the pages
 * with a text layer were stored before the run was queued, and `scanPages` is
 * how many of the others there are, so the document has that many pages more
 * than those stored from text, and the ones with no stored page yet are the
 * ones to read. A picture has one page.
 */
export function pagesToRead(
  scanPages: number,
  stored: readonly StoredPage[],
): number[] {
  const fromText = stored.filter((page) => page.readBy !== "MODEL").length;
  const done = new Set(stored.map((page) => page.pageNo));
  const pages: number[] = [];
  for (let pageNo = 1; pageNo <= fromText + scanPages; pageNo += 1) {
    if (!done.has(pageNo)) pages.push(pageNo);
  }
  return pages;
}

interface PageRead {
  readonly assembled: Extract<AssembledPage, { ok: true }>;
  readonly model: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
}

/**
 * One run of the vision job (ADR 0085): claims the row, then for each picture
 * not yet stored turns it into the picture a model is shown, has the model
 * transcribe it through the AI gateway, and stores the page and its lines in
 * one transaction. After the last page one transaction moves READING to
 * EXTRACTING, and the fields job (ADR 0079) is added after the commit.
 *
 * The claim is one conditional update, so a job delivered twice calls the
 * model once. Every model call is outside any transaction. A run that finds
 * the row on another run, or no longer READING, does nothing: that is how a
 * stale job, a duplicate and a retry stay harmless. Nothing here logs a line,
 * an image, an answer or a file name, and no picture is stored: a retry
 * rebuilds the picture from the original.
 */
@Injectable()
export class DocumentVisionService {
  private readonly logger = new Logger(DocumentVisionService.name);
  private readonly assembler = new PageReadAssembler();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentStore) private readonly store: DocumentStore,
    @Inject(DocumentAuditor) private readonly auditor: DocumentAuditor,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
    @Inject(Database) private readonly database: Database,
    @Inject(LlmGateway) private readonly gateway: LlmGateway,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(PageImageProcess) private readonly pictures: PageImageProcess,
    @Inject(DocumentQueue) private readonly queue: DocumentQueue,
    @Inject(DocumentTextService) private readonly text: DocumentTextService,
  ) {}

  async run(
    documentId: string,
    runNo: number,
    traceId: string,
  ): Promise<VisionOutcome> {
    const waiting = await this.documents.findById(documentId);
    if (
      waiting?.runNo !== runNo ||
      waiting.status !== "READING" ||
      waiting.visionQueuedAt === null
    ) {
      return "skipped";
    }
    const claimed = await this.documents.claimVision(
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

  /** The run after the claim. Throws what the AI gateway throws, and anything else that goes wrong. */
  private async read(
    document: DocumentRecord,
    traceId: string,
  ): Promise<VisionOutcome> {
    const kind = kindOfObjectKey(document.objectKey);
    if (kind !== "png" && kind !== "jpeg" && kind !== "pdf") {
      return this.stop(document, traceId, "UNSUPPORTED", "needs_vision");
    }
    const bytes = await this.bytesOf(document, traceId);
    if (bytes === null) {
      return this.stop(document, traceId, "FAILED", "storage_error");
    }

    const already = await this.documents.pagesOf(document.id);
    // Ids run on from the highest stored, so that a mixed PDF's text pages and
    // the lines read from its scans never share one.
    let nextSegmentNo = 1 + highestSegmentNo(already);
    const blankThisRun: boolean[] = [];
    const startedAt = this.clock.now().getTime();
    const settings = this.config.documents.vision;

    for (const pageNo of pagesToRead(document.visionPages ?? 1, already)) {
      // Pages already stored stay: a retry pays only for the rest.
      if (this.clock.now().getTime() - startedAt > settings.budgetMs) {
        return this.stop(document, traceId, "FAILED", "ai_timed_out");
      }
      let image: PageImage;
      try {
        const rendered =
          kind === "pdf"
            ? await this.pictures.readPdfPage(bytes, pageNo)
            : await this.pictures.read(kind, bytes);
        if (rendered.kind === "refused") {
          return await this.refuse(
            document,
            traceId,
            rendered.code,
            rendered.findings,
          );
        }
        image = rendered.image;
      } catch (error) {
        return this.pictureEnded(document, traceId, error);
      }

      const read = await this.ask(
        document,
        traceId,
        image,
        pageNo,
        nextSegmentNo,
      );
      if (read === null) {
        return this.stop(document, traceId, "FAILED", "ai_bad_answer");
      }
      if (!(await this.storePage(document, traceId, read))) return "skipped";
      nextSegmentNo = read.assembled.nextSegmentNo;
      blankThisRun.push(read.assembled.kind === "blank");
    }
    return this.finish(document, traceId, blankThisRun);
  }

  /**
   * The model's transcript of one picture, assembled. Asks again once when the
   * assembler refuses the answer, and gives null when the second is refused
   * too. The gateway runs the destination check before every send.
   */
  private async ask(
    document: DocumentRecord,
    traceId: string,
    image: PageImage,
    pageNo: number,
    firstSegmentNo: number,
  ): Promise<PageRead | null> {
    const origin = documentOriginOf(this.config.dataOrigin, document.attested);
    const part = {
      type: "image",
      mediaType: image.mediaType,
      dataBase64: Buffer.from(image.bytes).toString("base64"),
    } as const;
    let inputTokens = 0;
    let outputTokens = 0;
    for (let asked = 1; asked <= ASKS_PER_PAGE; asked += 1) {
      const answer = await this.gateway.generateObject(
        {
          feature: READ_PAGE_FEATURE,
          promptVersion: READ_PAGE_PROMPT_VERSION,
          // A picture is read before anything says what it is of.
          classification: sensitivityOf(null),
          origin,
          actor: null,
          traceId,
          documentId: document.id,
        },
        readPageCall(part, image.width, image.height),
      );
      inputTokens += answer.usage.inputTokens;
      outputTokens += answer.usage.outputTokens;
      const assembled = this.assembler.assemble({
        answer: answer.object,
        sent: { width: image.width, height: image.height },
        pageNo,
        firstSegmentNo,
      });
      if (assembled.ok) {
        return {
          assembled,
          model: answer.usage.model,
          inputTokens,
          outputTokens,
        };
      }
    }
    return null;
  }

  /** One page, its lines and its audit row in one transaction, only for the run that holds the claim. */
  private async storePage(
    document: DocumentRecord,
    traceId: string,
    read: PageRead,
  ): Promise<boolean> {
    const { assembled } = read;
    return this.database.transaction(async () => {
      const row = await this.documents.lock(document.id);
      // The row moved on while the model answered (the sweep, or a retry): write nothing.
      if (
        row?.runNo !== document.runNo ||
        row.status !== "READING" ||
        row.visionStartedAt === null
      ) {
        return false;
      }
      await this.documents.insertModelPage(document.id, assembled.page, {
        model: read.model,
        promptVersion: READ_PAGE_PROMPT_VERSION,
        linesLeftOut: assembled.leftOut,
      });
      await this.auditor.pageReadByModel(document, traceId, {
        page: assembled.page.pageNo,
        ...assembled.counts,
        leftOut: assembled.leftOut,
        model: read.model,
        promptVersion: READ_PAGE_PROMPT_VERSION,
        inputTokens: read.inputTokens,
        outputTokens: read.outputTokens,
      });
      return true;
    });
  }

  /** After the last page: nothing legible ends the run, else READING moves to EXTRACTING. */
  private async finish(
    document: DocumentRecord,
    traceId: string,
    blankThisRun: readonly boolean[],
  ): Promise<VisionOutcome> {
    const pages = await this.documents.pagesOf(document.id);
    const counts = countsOf(pages);
    const lines = pages.flatMap((page) => page.segments);
    if (lines.length === 0) {
      const allBlank =
        blankThisRun.length > 0 && blankThisRun.every((blank) => blank);
      return this.stop(
        document,
        traceId,
        "UNSUPPORTED",
        allBlank ? "no_text_layer" : "nothing_legible",
      );
    }
    // Only a document read by the model alone is judged by its lines: a mixed
    // PDF has text it can stand on, and its unsure lines stay capped and marked.
    const modelOnly = pages.every((page) => page.readBy === "MODEL");
    const unsure = lines.filter((segment) =>
      segment.flags.some(
        (flag) => flag.flag === "model_read" && flag.legibility === "unsure",
      ),
    ).length;
    if (modelOnly && unsure * 2 > lines.length) {
      return this.stop(document, traceId, "UNSUPPORTED", "nothing_legible");
    }
    const model = pages.find((page) => page.readBy === "MODEL")?.readModel;
    const ended = await this.database.transaction(async () => {
      const done = await this.documents.endVision(document.id, document.runNo, {
        counts,
        traceId,
        now: this.clock.now(),
      });
      if (!done) return false;
      await this.auditor.readByModel(document, counts, traceId, {
        model: model ?? "",
        promptVersion: READ_PAGE_PROMPT_VERSION,
      });
      return true;
    });
    if (!ended) return "skipped";
    // After the commit, so the job never runs before the pages exist. A job
    // that is not added leaves the row EXTRACTING and unclaimed: the sweep adds it.
    await this.queue.enqueueFields(document.id, document.runNo, traceId);
    return "read";
  }

  /** The child gave no picture: a failure, or after a retry a file taken to be unreadable. */
  private async pictureEnded(
    document: DocumentRecord,
    traceId: string,
    error: unknown,
  ): Promise<VisionOutcome> {
    const code: DocumentReason =
      error instanceof ReaderFailedError ? error.code : "reader_error";
    this.logger.warn(
      { traceId, documentId: document.id, runNo: document.runNo, code },
      "Turning a picture for the vision model ended without a result",
    );
    // As the PDF reader's retry rule does (ADR 0076, decision 3): a crash or
    // an unusable answer on a run after a retry is the file, not the machine.
    if (
      document.retryCount >= 1 &&
      (code === "crashed" || code === "bad_output")
    ) {
      return this.refuse(document, traceId, "unreadable");
    }
    return this.stop(document, traceId, "FAILED", code);
  }

  private async endAfterError(
    document: DocumentRecord,
    traceId: string,
    error: unknown,
  ): Promise<VisionOutcome> {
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
        "Reading the pictures of a document failed",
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
        known ?? "reader_error",
      );
    } catch (endError) {
      // The row stays READING and claimed: the sweep ends it once its limit has passed.
      this.logger.error(
        {
          traceId,
          documentId: document.id,
          runNo: document.runNo,
          errorName: endError instanceof Error ? endError.name : "NonError",
        },
        "The end of a vision run could not be written; the sweep will end it",
      );
      return "lost";
    }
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

  /** Ends the run on a stop: the row and its audit row in one transaction. */
  private async stop(
    document: DocumentRecord,
    traceId: string,
    status: RunEnd["status"],
    reasonCode: DocumentReason,
  ): Promise<VisionOutcome> {
    const ended = await this.database.transaction(async () => {
      const done = await this.documents.endRun(document.id, document.runNo, {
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

  /** A picture the child would not take: refused, and its stored copy deleted as every refusal's is. */
  private async refuse(
    document: DocumentRecord,
    traceId: string,
    reasonCode: DocumentReason,
    findings: readonly string[] = [],
  ): Promise<VisionOutcome> {
    const ended = await this.database.transaction(async () => {
      const done = await this.documents.endRun(document.id, document.runNo, {
        status: "REFUSED",
        reasonCode,
        traceId,
        now: this.clock.now(),
      });
      if (!done) return false;
      await this.auditor.refused(document, reasonCode, findings, traceId);
      return true;
    });
    if (!ended) return "skipped";
    await this.text.deleteObject(document, traceId);
    return "refused";
  }
}

/** The long edge and tier a settings value and a model id make: used by the module and by tests. */
export function pictureCapsOf(
  settings: AppConfig["documents"]["vision"],
  modelId: string,
) {
  const tier = tierOf(modelId);
  return {
    maxEdge: tier.maxEdge,
    maxTokens: tier.maxTokens,
    longEdge: settings.longEdge,
    maxMegapixels: settings.maxMegapixels,
    maxBytes: settings.maxImageBytes,
  };
}
