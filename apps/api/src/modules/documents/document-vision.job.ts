import { Inject, Injectable } from "@nestjs/common";
import type { Job } from "bullmq";
import { errorNameOf } from "../../common/error-name.js";
import { AppConfig } from "../../config/app-config.js";
import { RunningProcess } from "../../config/running-process.js";
import { QueueConsumer } from "../../queue/queue-consumer.js";
import { RedisService } from "../../redis/redis.service.js";
import { visionJobDataSchema } from "./document-queue.js";
import { DocumentVisionService } from "./document-vision.service.js";
import {
  DOCUMENT_VISION_QUEUE,
  READ_PAGES_JOB,
} from "./domain/document-lifecycle.js";

/**
 * Reads the pictures of a document (ADR 0085). It has a queue and a connection
 * of its own because a run can take minutes, one model call for each picture,
 * and must not hold up the reading of other files. The read job sweeps for it.
 */
@Injectable()
export class DocumentVisionJob extends QueueConsumer {
  constructor(
    @Inject(AppConfig) config: AppConfig,
    @Inject(RunningProcess) running: RunningProcess,
    @Inject(RedisService) redis: RedisService,
    @Inject(DocumentVisionService)
    private readonly vision: DocumentVisionService,
  ) {
    super(running, redis, {
      queue: DOCUMENT_VISION_QUEUE,
      enabled: config.documents.read.enabled,
      concurrency: config.documents.vision.concurrency,
    });
  }

  async handle(job: Job): Promise<void> {
    if (job.name !== READ_PAGES_JOB) return;
    const { documentId, runNo, traceId } = this.dataOf(
      job,
      visionJobDataSchema,
    );
    await this.vision.run(documentId, runNo, traceId);
  }

  protected failed(error: unknown): void {
    this.logger.error(
      { errorName: errorNameOf(error) },
      "A document vision job failed",
    );
  }
}
