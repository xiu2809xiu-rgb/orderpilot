import { Inject, Injectable, Logger } from "@nestjs/common";
import { z } from "zod";
import { AppConfig } from "../../config/app-config.js";
import { QueueService } from "../../queue/queue.service.js";
import {
  DOCUMENT_FIELDS_QUEUE,
  DOCUMENT_VISION_QUEUE,
  DOCUMENTS_QUEUE,
  fieldsJobIdOf,
  jobIdOf,
  READ_DOCUMENT_JOB,
  READ_FIELDS_JOB,
  READ_PAGES_JOB,
  visionJobIdOf,
} from "./domain/document-lifecycle.js";

/**
 * How long a caller waits for the queue to take a job. The shared Redis client
 * queues commands while Redis is away instead of failing them, so an add can
 * wait for ever, and a request or a sweep waiting on it would hang with it.
 */
export const ENQUEUE_LIMIT_MS = 2_000;

/** What a read job carries: ids and a trace id, never content. It is checked on the way out of the queue. */
export const readJobDataSchema = z.object({
  documentId: z.uuid(),
  runNo: z.int().min(1),
  traceId: z.string().min(1),
});
export type ReadJobData = z.infer<typeof readJobDataSchema>;
/** The fields job carries the same three values, checked the same way. */
export const fieldsJobDataSchema = readJobDataSchema;
export type FieldsJobData = ReadJobData;
/** And the vision job (ADR 0085). */
export const visionJobDataSchema = readJobDataSchema;
export type VisionJobData = ReadJobData;

/** Where one job goes: its queue, its name, its id and the words a log line uses for it. */
interface JobKind {
  readonly queue: string;
  readonly name: string;
  readonly jobId: string;
  readonly what: string;
}

/**
 * Adds the read job, or the fields job, of one run of one document. The job id
 * carries the run number, because BullMQ ignores an add whose id still exists
 * among its kept finished or failed jobs. Both jobs share one way of adding,
 * with its time limit.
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
  enqueue(
    documentId: string,
    runNo: number,
    traceId: string,
  ): Promise<boolean> {
    return this.add(
      {
        queue: DOCUMENTS_QUEUE,
        name: READ_DOCUMENT_JOB,
        jobId: jobIdOf(documentId, runNo),
        what: "read job",
      },
      { documentId, runNo, traceId },
    );
  }

  /** The same for the fields job, called after the commit that stores the pages. */
  enqueueFields(
    documentId: string,
    runNo: number,
    traceId: string,
  ): Promise<boolean> {
    return this.add(
      {
        queue: DOCUMENT_FIELDS_QUEUE,
        name: READ_FIELDS_JOB,
        jobId: fieldsJobIdOf(documentId, runNo),
        what: "fields job",
      },
      { documentId, runNo, traceId },
    );
  }

  /** The same for the vision job, called after the commit that marks the run as one. */
  enqueueVision(
    documentId: string,
    runNo: number,
    traceId: string,
  ): Promise<boolean> {
    return this.add(
      {
        queue: DOCUMENT_VISION_QUEUE,
        name: READ_PAGES_JOB,
        jobId: visionJobIdOf(documentId, runNo),
        what: "vision job",
      },
      { documentId, runNo, traceId },
    );
  }

  private async add(kind: JobKind, data: ReadJobData): Promise<boolean> {
    if (!this.config.documents.read.enabled) return false;
    const { documentId, traceId } = data;
    let timer: NodeJS.Timeout | undefined;
    try {
      const added = this.queues
        .queue<ReadJobData>(kind.queue)
        .add(kind.name, data, {
          jobId: kind.jobId,
          // One attempt: a run that ends badly ends as FAILED and the person
          // starts the next one. A row that is stuck is for the sweep.
          attempts: 1,
        });
      // An add that comes back after the limit may still fail: nobody is
      // waiting for it by then, and it must not become an unhandled rejection.
      added.catch(() => undefined);
      const late = new Promise<false>((resolve) => {
        timer = setTimeout(() => {
          resolve(false);
        }, ENQUEUE_LIMIT_MS);
      });
      const took = await Promise.race([added.then(() => true as const), late]);
      if (!took) {
        // A late success is harmless: the job carries its run number, and the
        // run checks it. The sweep adds the job again for a row still waiting.
        this.logger.error(
          { traceId, documentId },
          `The ${kind.what} was not taken in time; the sweep will add it again`,
        );
      }
      return took;
    } catch (error) {
      this.logger.error(
        {
          traceId,
          documentId,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        `The ${kind.what} could not be added; the sweep will add it again`,
      );
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
