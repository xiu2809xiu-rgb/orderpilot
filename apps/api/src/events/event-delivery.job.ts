import { Inject, Injectable } from "@nestjs/common";
import type { Job } from "bullmq";
import { errorNameOf } from "../common/error-name.js";
import { AppConfig } from "../config/app-config.js";
import { RunningProcess } from "../config/running-process.js";
import { QueueConsumer } from "../queue/queue-consumer.js";
import { RedisService } from "../redis/redis.service.js";
import { EventDeliveryService } from "./event-delivery.service.js";
import { DELIVER_EVENTS_JOB, EVENTS_QUEUE } from "./event-wake-up.js";

/**
 * Hands out the events of the outbox (ADR 0111). A job in the queue wakes it,
 * and its sweep looks at start-up and every minute, so an event whose wake-up
 * was lost waits a minute and no longer.
 */
@Injectable()
export class EventDeliveryJob extends QueueConsumer {
  constructor(
    @Inject(AppConfig) config: AppConfig,
    @Inject(RunningProcess) running: RunningProcess,
    @Inject(RedisService) redis: RedisService,
    @Inject(EventDeliveryService)
    private readonly delivery: EventDeliveryService,
  ) {
    super(running, redis, {
      queue: EVENTS_QUEUE,
      enabled: config.events.deliveryEnabled,
    });
  }

  async handle(job: Job): Promise<void> {
    if (job.name !== DELIVER_EVENTS_JOB) return;
    await this.deliver();
  }

  protected override async sweep(): Promise<void> {
    await this.deliver();
    await this.delivery.cleanUp();
  }

  /** A run that is under way when the process stops ends after the event it is at. */
  private async deliver(): Promise<void> {
    await this.delivery.deliverDue(() => !this.stopping);
  }

  /** The class of the error only: a database error can quote the row it failed on. */
  protected failed(error: unknown): void {
    this.logger.error(
      { errorName: errorNameOf(error) },
      "The event delivery failed; the next sweep goes on",
    );
  }
}
