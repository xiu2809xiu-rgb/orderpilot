import { Inject, Injectable, Logger } from "@nestjs/common";
import { errorNameOf } from "../common/error-name.js";
import { AppConfig } from "../config/app-config.js";
import { takenInTime } from "../queue/enqueue.js";
import { QueueService } from "../queue/queue.service.js";

export const EVENTS_QUEUE = "events";
export const DELIVER_EVENTS_JOB = "deliver";

/**
 * Tells the delivery that an event is waiting, once it is committed. The job
 * carries no event and no id: it says "look", and the outbox says what is due.
 * It has no job id either, because BullMQ ignores an add whose id is still
 * running, and that run may have looked already.
 *
 * Losing one is harmless. The sweep of the delivery finds the event.
 */
@Injectable()
export class EventWakeUp {
  private readonly logger = new Logger(EventWakeUp.name);

  constructor(
    @Inject(QueueService) private readonly queues: QueueService,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}

  async send(traceId: string): Promise<void> {
    if (!this.config.events.deliveryEnabled) return;
    try {
      const taken = await takenInTime(
        this.queues.queue<{ traceId: string }>(EVENTS_QUEUE).add(
          DELIVER_EVENTS_JOB,
          { traceId },
          // One attempt, and nothing kept: the outbox holds what is still to do.
          { attempts: 1, removeOnComplete: true, removeOnFail: true },
        ),
      );
      if (!taken) {
        this.logger.error(
          { traceId },
          "The queue took too long to wake the event delivery; the sweep will deliver the event",
        );
      }
    } catch (error) {
      this.logger.error(
        { traceId, errorName: errorNameOf(error) },
        "The event delivery could not be woken; the sweep will deliver the event",
      );
    }
  }
}
