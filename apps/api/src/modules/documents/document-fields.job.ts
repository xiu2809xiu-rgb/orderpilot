import { Inject, Injectable } from "@nestjs/common";
import type { Job } from "bullmq";
import { errorNameOf } from "../../common/error-name.js";
import { AppConfig } from "../../config/app-config.js";
import { RunningProcess } from "../../config/running-process.js";
import { QueueConsumer } from "../../queue/queue-consumer.js";
import { RedisService } from "../../redis/redis.service.js";
import { fieldsJobDataSchema } from "./document-queue.js";
import { DocumentFieldsService } from "./document-fields.service.js";
import {
  DOCUMENT_FIELDS_QUEUE,
  READ_FIELDS_JOB,
} from "./domain/document-lifecycle.js";

/**
 * Reads the type of a document first and a customer PO's fields next, one
 * document at a time (ADR 0079, ADR 0095); its names stay as they were. It has
 * a queue and a connection of its own because a model call can take minutes,
 * and must not hold up the reading of other files. The read job sweeps for it.
 */
@Injectable()
export class DocumentFieldsJob extends QueueConsumer {
  constructor(
    @Inject(AppConfig) config: AppConfig,
    @Inject(RunningProcess) running: RunningProcess,
    @Inject(RedisService) redis: RedisService,
    @Inject(DocumentFieldsService)
    private readonly fields: DocumentFieldsService,
  ) {
    super(running, redis, {
      queue: DOCUMENT_FIELDS_QUEUE,
      enabled: config.documents.read.enabled,
    });
  }

  async handle(job: Job): Promise<void> {
    if (job.name !== READ_FIELDS_JOB) return;
    const { documentId, runNo, traceId } = this.dataOf(
      job,
      fieldsJobDataSchema,
    );
    await this.fields.run(documentId, runNo, traceId);
  }

  protected failed(error: unknown): void {
    this.logger.error(
      { errorName: errorNameOf(error) },
      "A document fields job failed",
    );
  }
}
