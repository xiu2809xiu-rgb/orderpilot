import { Global, Module } from "@nestjs/common";
import { Clock, SystemClock } from "../common/clock.js";
import { QueueModule } from "../queue/queue.module.js";
import { EventDeliveryJob } from "./event-delivery.job.js";
import { EventDeliveryService } from "./event-delivery.service.js";
import { EventHandlers } from "./event-handlers.js";
import { EventPublisher } from "./event-publisher.js";
import { EventWakeUp } from "./event-wake-up.js";
import { OutboxRepository } from "./outbox.repository.js";

/**
 * Domain events through a transactional outbox (P-15, ADR 0111). Global: any
 * module may publish an event of its own, or register a handler for one of
 * somebody else's. How to do either is in docs/architecture/domain-events.md.
 */
@Global()
@Module({
  imports: [QueueModule],
  providers: [
    { provide: Clock, useClass: SystemClock },
    OutboxRepository,
    EventWakeUp,
    EventPublisher,
    EventHandlers,
    EventDeliveryService,
    EventDeliveryJob,
  ],
  exports: [EventPublisher, EventHandlers],
})
export class EventsModule {}
