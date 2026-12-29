import {
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import type { Redis } from "ioredis";
import type { z } from "zod";
import type { RunningProcess } from "../config/running-process.js";
import type { RedisService } from "../redis/redis.service.js";
import { SiteUse } from "../redis/site-use.js";
import { QUEUE_PREFIX } from "./queue.service.js";
import { SweepRhythm } from "./sweep-rhythm.js";

const STOP_LIMIT_MS = 5_000;
const SWEEP_EVERY_MS = 60_000;

export interface ConsumerSettings {
  readonly queue: string;
  /** Whether the configuration has this work switched on. */
  readonly enabled: boolean;
  /** How many jobs of this queue may run at the same time. One unless it says more. */
  readonly concurrency?: number;
}

/**
 * Works through one queue, in the process that runs the jobs (ADR 0111). What
 * every consumer needs is here once: a connection of its own, silence while
 * Redis is away, an end that does not wait for ever and, for one that has it,
 * a sweep that finds what the queue has lost. It looks at start-up, and then
 * every minute while somebody uses the site and once an hour while nobody does.
 */
export abstract class QueueConsumer
  implements OnApplicationBootstrap, OnModuleDestroy
{
  protected readonly logger: Logger;
  /** True once the process is about to end. A long run may look at it between two pieces of work. */
  protected stopping = false;
  /** When it is time for a sweep. A job that is itself a sweep asks it too. */
  protected readonly rhythm: SweepRhythm;

  private worker: Worker | null = null;
  private connection: Redis | null = null;
  private timer: NodeJS.Timeout | null = null;
  private sweepUnderWay: Promise<void> | null = null;

  protected constructor(
    private readonly running: RunningProcess,
    private readonly redis: RedisService,
    private readonly settings: ConsumerSettings,
  ) {
    this.logger = new Logger(new.target.name);
    this.rhythm = new SweepRhythm(new SiteUse(redis));
  }

  abstract handle(job: Job): Promise<void>;

  /** Writes the line for a failure. Each consumer knows what its errors may quote. */
  protected abstract failed(error: unknown, what: "job" | "sweep"): void;

  protected sweep?(): Promise<void>;

  /**
   * Every module has registered by now what it brings. Not awaited, so that a
   * Redis outage cannot stop the process from starting.
   */
  onApplicationBootstrap(): void {
    if (this.settings.enabled && this.running.runsJobs) this.start();
  }

  start(): void {
    this.stopping = false;
    // A worker blocks its connection while it waits, so it needs its own.
    this.connection = this.redis.client.duplicate();
    this.connection.on("error", () => undefined);
    this.worker = new Worker(this.settings.queue, (job) => this.handle(job), {
      connection: this.connection,
      prefix: QUEUE_PREFIX,
      concurrency: this.settings.concurrency ?? 1,
    });
    this.worker.on("error", () => undefined);
    this.worker.on("failed", (_job, error) => {
      this.failed(error, "job");
    });
    if (!this.sweep) return;
    this.sweepOnce();
    this.timer = setInterval(() => {
      this.sweepOnce();
    }, SWEEP_EVERY_MS);
    this.timer.unref();
  }

  /**
   * Sweeps if it is time for it, unless the last one is still running. With
   * Redis away one can take a long time, and a new one every minute on top of
   * it would pile up and touch the same rows again.
   */
  sweepOnce(): void {
    if (!this.sweep || this.sweepUnderWay) return;
    this.sweepUnderWay = this.rhythm
      .look(async () => this.sweep?.())
      .catch((error: unknown) => {
        this.failed(error, "sweep");
      })
      .finally(() => {
        this.sweepUnderWay = null;
      });
  }

  /** Lets what is under way finish. With Redis down that can take for ever, so it gets a time limit. */
  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    const limit = new Promise<void>((resolve) => {
      setTimeout(resolve, STOP_LIMIT_MS).unref();
    });
    const finished = Promise.all([this.worker?.close(), this.sweepUnderWay]);
    await Promise.race([finished, limit]);
    this.connection?.disconnect();
    this.worker = null;
    this.connection = null;
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  /** What the job says, or its end: trying a message again that is not ours would not make it ours. */
  protected dataOf<Data>(job: Job, schema: z.ZodType<Data>): Data {
    const data = schema.safeParse(job.data);
    if (!data.success) {
      throw new UnrecoverableError(`Not a job of ${this.settings.queue}`);
    }
    return data.data;
  }
}
