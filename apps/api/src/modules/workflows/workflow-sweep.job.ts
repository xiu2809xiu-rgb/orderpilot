import { Inject, Injectable } from "@nestjs/common";
import { AppConfig } from "../../config/app-config.js";
import { RunningProcess } from "../../config/running-process.js";
import { QueueConsumer } from "../../queue/queue-consumer.js";
import { QueueService } from "../../queue/queue.service.js";
import { RedisService } from "../../redis/redis.service.js";
import { TaskSweepService } from "./task-sweep.service.js";

export const SWEEP_QUEUE = "workflow-sweep";
export const SWEEP_SCHEDULER = "every-so-often";

/**
 * Runs the sweep as a repeating BullMQ job, with the queue's retries (ADR
 * 0042). BullMQ gives a run to one consumer only, so more than one process
 * that works through the queues does no harm.
 */
@Injectable()
export class WorkflowSweepJob extends QueueConsumer {
  constructor(
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(RunningProcess) running: RunningProcess,
    @Inject(RedisService) redis: RedisService,
    @Inject(QueueService) private readonly queues: QueueService,
    @Inject(TaskSweepService) private readonly sweeps: TaskSweepService,
  ) {
    super(running, redis, {
      queue: SWEEP_QUEUE,
      enabled: config.workflows.sweepSeconds > 0,
    });
  }

  override start(seconds = this.config.workflows.sweepSeconds): void {
    super.start();
    this.queues
      .queue(SWEEP_QUEUE)
      .upsertJobScheduler(
        SWEEP_SCHEDULER,
        { every: seconds * 1_000 },
        { name: "sweep" },
      )
      .catch((error: unknown) => {
        this.logger.error({ err: error }, "The workflow sweep did not start");
      });
  }

  /** The queue brings a run every so often. While nobody uses the site, only the first of an hour looks. */
  async handle(): Promise<void> {
    await this.rhythm.look(() => this.sweeps.sweep());
  }

  protected failed(error: unknown): void {
    this.logger.error({ err: error }, "A workflow sweep failed");
  }
}
