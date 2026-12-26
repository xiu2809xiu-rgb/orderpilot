import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { Worker, type Job } from "bullmq";
import type { Redis } from "ioredis";
import { errorNameOf } from "../common/error-name.js";
import { AppConfig } from "../config/app-config.js";
import { QUEUE_PREFIX } from "../queue/queue.service.js";
import { RedisService } from "../redis/redis.service.js";
import { EventDeliveryService } from "./event-delivery.service.js";
import { DELIVER_EVENTS_JOB, EVENTS_QUEUE } from "./event-wake-up.js";

const STOP_LIMIT_MS = 5_000;
const SWEEP_EVERY_MS = 60_000;

/**
 * Runs the event delivery inside the API process that serves requests, as the
 * other jobs do until P-15's third step moves them all to the worker. A job in
 * the queue wakes it, and it looks for itself at start-up and every minute, so
 * an event whose wake-up was lost waits a minute and no longer. It starts only
 * where an HTTP server exists, so the seed delivers nothing.
 */
@Injectable()
export class EventDeliveryJob
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(EventDeliveryJob.name);
  private worker: Worker | null = null;
  private connection: Redis | null = null;
  private timer: NodeJS.Timeout | null = null;
  private sweeping = false;
  private stopping = false;

  constructor(
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(EventDeliveryService)
    private readonly delivery: EventDeliveryService,
    @Inject(HttpAdapterHost) private readonly host: HttpAdapterHost,
  ) {}

  /** Every module has registered its handlers by now. Not awaited, so that a Redis outage cannot stop the API from starting. */
  onApplicationBootstrap(): void {
    const server: unknown = this.host.httpAdapter;
    if (!this.config.events.deliveryEnabled || !server) return;
    this.start();
  }

  start(): void {
    // A worker blocks its connection while it waits, so it needs its own.
    this.connection = this.redis.client.duplicate();
    this.connection.on("error", () => undefined);
    this.worker = new Worker(EVENTS_QUEUE, (job) => this.handle(job), {
      connection: this.connection,
      prefix: QUEUE_PREFIX,
      concurrency: 1,
    });
    this.worker.on("error", () => undefined);
    this.worker.on("failed", (_job, error) => {
      this.failed(error);
    });
    this.sweepOnce();
    this.timer = setInterval(() => {
      this.sweepOnce();
    }, SWEEP_EVERY_MS);
    this.timer.unref();
  }

  /** Starts a sweep unless the last one is still running. */
  sweepOnce(): void {
    if (this.sweeping) return;
    this.sweeping = true;
    this.sweep()
      .catch((error: unknown) => {
        this.failed(error);
      })
      .finally(() => {
        this.sweeping = false;
      });
  }

  async handle(job: Job): Promise<void> {
    if (job.name !== DELIVER_EVENTS_JOB) return;
    await this.deliver();
  }

  /** With Redis down, close() can wait for ever, so it gets a time limit. A run that is under way ends after the event it is at. */
  async stop(): Promise<void> {
    this.stopping = true;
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

  private async sweep(): Promise<void> {
    await this.deliver();
    await this.delivery.cleanUp();
  }

  private async deliver(): Promise<void> {
    await this.delivery.deliverDue(() => !this.stopping);
  }

  /** The class of the error only: a database error can quote the row it failed on. */
  private failed(error: unknown): void {
    this.logger.error(
      { errorName: errorNameOf(error) },
      "The event delivery failed; the next sweep goes on",
    );
  }
}
