import { Inject, Injectable, Logger } from "@nestjs/common";
import { z } from "zod";
import { AppConfig } from "../../config/app-config.js";
import { QueueService } from "../../queue/queue.service.js";
import {
  DOCUMENTS_QUEUE,
  jobIdOf,
  READ_DOCUMENT_JOB,
} from "./domain/document-lifecycle.js";

/** What a read job carries: ids and a trace id, never content. It is checked on the way out of the queue. */
export const readJobDataSchema = z.object({
  documentId: z.uuid(),
  runNo: z.int().min(1),
  traceId: z.string().min(1),
});
export type ReadJobData = z.infer<typeof readJobDataSchema>;

/**
 * Adds the read job of one run of one document. The job id carries the run
 * number, because BullMQ ignores an add whose id still exists among its kept
 * finished or failed jobs.
 */
@Injectable()
export class DocumentQueue {
  private readonly logger = new Logger(DocumentQueue.name);

  constructor(
    @Inject(QueueService) private readonly queues: QueueService,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}

  /**
   * Called after the transaction of the row has committed. The row is stored
   * whatever happens here, so a failure is logged and the sweep adds the job
   * again. Nothing is added while reading is switched off.
   */
  async enqueue(
    documentId: string,
    runNo: number,
    traceId: string,
  ): Promise<boolean> {
    if (!this.config.documents.read.enabled) return false;
    try {
      await this.queues.queue<ReadJobData>(DOCUMENTS_QUEUE).add(
        READ_DOCUMENT_JOB,
        { documentId, runNo, traceId },
        // One attempt: a run that ends badly ends as FAILED and the person
        // starts the next one. A row that is stuck is for the sweep.
        { jobId: jobIdOf(documentId, runNo), attempts: 1 },
      );
      return true;
    } catch (error) {
      this.logger.error(
        {
          traceId,
          documentId,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "The read job could not be added; the sweep will add it again",
      );
      return false;
    }
  }
}
