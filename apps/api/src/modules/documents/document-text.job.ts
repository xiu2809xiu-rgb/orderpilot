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
import { readJobDataSchema } from "./document-queue.js";
import { DocumentSweepService } from "./document-sweep.service.js";
import { DocumentTextService } from "./document-text.service.js";
import {
  DOCUMENTS_QUEUE,
  READ_DOCUMENT_JOB,
} from "./domain/document-lifecycle.js";

const STOP_LIMIT_MS = 5_000;
const SWEEP_EVERY_MS = 60_000;

/**
 * Consumes the read jobs of the `documents` queue, one at a time, inside the
 * API process that serves requests, as the workflow sweep does (ADR 0042): the
 * worker process has no module graph until P-15. It starts only where an HTTP
 * server exists, so the seed, which boots the same modules, never reads a
 * document. It also runs the sweep at start-up and every minute.
 */
@Injectable()
export class DocumentTextJob
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DocumentTextJob.name);
  private worker: Worker | null = null;
  private connection: Redis | null = null;
  private timer: NodeJS.Timeout | null = null;
  private sweeping = false;

  constructor(
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(DocumentTextService) private readonly text: DocumentTextService,
    @Inject(DocumentSweepService) private readonly sweeps: DocumentSweepService,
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
    this.worker = new Worker(DOCUMENTS_QUEUE, (job) => this.handle(job), {
      connection: this.connection,
      prefix: QUEUE_PREFIX,
      concurrency: 1,
    });
    this.worker.on("error", () => undefined);
    this.worker.on("failed", (_job, error) => {
      this.logger.error({ err: error }, "A document read job failed");
    });
    this.sweepOnce();
    this.timer = setInterval(() => {
      this.sweepOnce();
    }, SWEEP_EVERY_MS);
    this.timer.unref();
  }

  /**
   * Starts a sweep unless the last one is still running. With Redis away a
   * sweep can wait a long time, and a new one every minute on top of it would
   * pile up and bump the same rows again.
   */
  sweepOnce(): void {
    if (this.sweeping) return;
    this.sweeping = true;
    this.sweeps
      .sweep()
      .catch((error: unknown) => {
        this.logger.error({ err: error }, "The document sweep failed");
      })
      .finally(() => {
        this.sweeping = false;
      });
  }

  async handle(job: Job): Promise<void> {
    if (job.name !== READ_DOCUMENT_JOB) return;
    const data = readJobDataSchema.safeParse(job.data);
    // Retrying a message that is not ours would not make it ours.
    if (!data.success) throw new UnrecoverableError("Not a read job");
    await this.text.run(
      data.data.documentId,
      data.data.runNo,
      data.data.traceId,
    );
  }

  /** With Redis down, close() can wait for ever, so it gets a time limit. */
  async stop(): Promise<void> {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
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
