import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import type { Redis } from "ioredis";
import { AppConfig } from "../../config/app-config.js";
import { QUEUE_PREFIX } from "../../queue/queue.service.js";
import { RedisService } from "../../redis/redis.service.js";
import { fieldsJobDataSchema } from "./document-queue.js";
import { DocumentFieldsService } from "./document-fields.service.js";
import {
  DOCUMENT_FIELDS_QUEUE,
  READ_FIELDS_JOB,
} from "./domain/document-lifecycle.js";

const STOP_LIMIT_MS = 5_000;

/**
 * Consumes the `document-fields` queue, one job at a time, inside the API
 * process that serves requests, as the read job does (ADR 0076, ADR 0079). The
 * job reads the type of a document first and a customer PO's fields next
 * (ADR 0095); its names stay as they were. It has a queue and a connection of its own because a model call can take
 * minutes, and it must not hold up the reading of other files. It starts only
 * where an HTTP server exists and reading is switched on. It has no sweep: the
 * read job's timer sweeps the fields rows too.
 */
@Injectable()
export class DocumentFieldsJob
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DocumentFieldsJob.name);
  private worker: Worker | null = null;
  private connection: Redis | null = null;

  constructor(
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(DocumentFieldsService)
    private readonly fields: DocumentFieldsService,
    @Inject(HttpAdapterHost) private readonly host: HttpAdapterHost,
  ) {}

  /** Not awaited, so that a Redis outage cannot stop the API from starting. */
  onApplicationBootstrap(): void {
    const server: unknown = this.host.httpAdapter;
    if (!this.config.documents.read.enabled || !server) return;
    this.start();
  }

  start(): void {
    // A worker blocks its connection while it waits, so it needs its own.
    this.connection = this.redis.client.duplicate();
    this.connection.on("error", () => undefined);
    this.worker = new Worker(DOCUMENT_FIELDS_QUEUE, (job) => this.handle(job), {
      connection: this.connection,
      prefix: QUEUE_PREFIX,
      concurrency: 1,
    });
    this.worker.on("error", () => undefined);
    this.worker.on("failed", (_job, error) => {
      this.logger.error(
        { errorName: error.name },
        "A document fields job failed",
      );
    });
  }

  async handle(job: Job): Promise<void> {
    if (job.name !== READ_FIELDS_JOB) return;
    const data = fieldsJobDataSchema.safeParse(job.data);
    // Retrying a message that is not ours would not make it ours.
    if (!data.success) throw new UnrecoverableError("Not a fields job");
    await this.fields.run(
      data.data.documentId,
      data.data.runNo,
      data.data.traceId,
    );
  }

  /** With Redis down, close() can wait for ever, so it gets a time limit. */
  async stop(): Promise<void> {
    const limit = new Promise<void>((resolve) => {
      setTimeout(resolve, STOP_LIMIT_MS).unref();
    });
    await Promise.race([this.worker?.close(), limit]);
    this.connection?.disconnect();
    this.worker = null;
    this.connection = null;
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }
}
