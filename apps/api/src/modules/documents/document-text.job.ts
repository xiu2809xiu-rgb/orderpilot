import { Inject, Injectable } from "@nestjs/common";
import type { Job } from "bullmq";
import { AppConfig } from "../../config/app-config.js";
import { RunningProcess } from "../../config/running-process.js";
import { QueueConsumer } from "../../queue/queue-consumer.js";
import { RedisService } from "../../redis/redis.service.js";
import { readJobDataSchema } from "./document-queue.js";
import { DocumentSweepService } from "./document-sweep.service.js";
import { DocumentTextService } from "./document-text.service.js";
import {
  DOCUMENTS_QUEUE,
  READ_DOCUMENT_JOB,
} from "./domain/document-lifecycle.js";

/**
 * Reads the text of stored files, one at a time (ADR 0076). Its sweep mends
 * what lost its job or its process, for the fields and the vision jobs too.
 */
@Injectable()
export class DocumentTextJob extends QueueConsumer {
  constructor(
    @Inject(AppConfig) config: AppConfig,
    @Inject(RunningProcess) running: RunningProcess,
    @Inject(RedisService) redis: RedisService,
    @Inject(DocumentTextService) private readonly text: DocumentTextService,
    @Inject(DocumentSweepService) private readonly sweeps: DocumentSweepService,
  ) {
    super(running, redis, {
      queue: DOCUMENTS_QUEUE,
      enabled: config.documents.read.enabled,
    });
  }

  async handle(job: Job): Promise<void> {
    if (job.name !== READ_DOCUMENT_JOB) return;
    const { documentId, runNo, traceId } = this.dataOf(job, readJobDataSchema);
    await this.text.run(documentId, runNo, traceId);
  }

  protected override async sweep(): Promise<void> {
    await this.sweeps.sweep();
  }

  protected failed(error: unknown, what: "job" | "sweep"): void {
    this.logger.error(
      { err: error },
      what === "job"
        ? "A document read job failed"
        : "The document sweep failed",
    );
  }
}
