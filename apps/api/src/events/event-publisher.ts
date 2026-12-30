import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  EVENT_DATA_SCHEMAS,
  type PublishedEventName,
} from "@orderpilot/shared";
import { Clock } from "../common/clock.js";
import { Database } from "../database/database.js";
import {
  EVENTS_COMPLETED_LATER,
  type EventSubject,
  type EventToPublish,
} from "./event-types.js";
import { EventWakeUp } from "./event-wake-up.js";
import { OutboxRepository } from "./outbox.repository.js";

/**
 * Publishes a domain event (P-15, ADR 0111). The event is stored in the
 * transaction of the change it tells of, so the two commit or roll back
 * together, and the delivery is woken after the commit.
 *
 * Call it while the transaction holds the lock of the record: that is what
 * makes the order the events are stored in the order they happened in.
 */
@Injectable()
export class EventPublisher {
  private readonly logger = new Logger(EventPublisher.name);

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(EventWakeUp) private readonly wakeUp: EventWakeUp,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async publish<Name extends PublishedEventName>(
    event: EventToPublish<Name>,
  ): Promise<void> {
    this.mustBeInTransaction(event.name);
    const { name, subject, traceId } = event;
    const now = this.clock.now();
    const stored = await this.outbox.add({
      name,
      idempotencyKey: `${name}:${subject.id}:${String(event.revision)}`,
      subject,
      actorUserId: event.actorUserId,
      traceId,
      occurredAt: event.occurredAt,
      // A shape its own schema refuses is a fault of the publisher: it throws here, and the change rolls back.
      data: EVENT_DATA_SCHEMAS[name].parse(event.data),
      completedAt: EVENTS_COMPLETED_LATER.includes(name) ? null : now,
      dueAt: now,
    });
    if (!stored) {
      this.logger.warn(
        { traceId, event: name, subject, revision: event.revision },
        "This event was published before, so it was not stored again",
      );
      return;
    }
    await this.database.afterCommit(() => this.wakeUp.send(traceId));
  }

  /**
   * First step of erasing a record whose events hold its values: waits for the
   * handlers that are at work on them, and lets no other start until this
   * transaction ends. Call it before you lock the record. A handler may need
   * that lock too, and the two would then wait for each other.
   *
   * The wait can last HANDLING_LIMIT_MS, so give the transaction more time.
   */
  async waitForHandlers(
    name: PublishedEventName,
    subject: EventSubject,
  ): Promise<void> {
    this.mustBeInTransaction(name);
    await this.outbox.hold(name, subject);
  }

  /**
   * Removes the events of one name about a record whose content is being
   * erased, in the transaction that erases it. For an event that holds values
   * of the record; one that names it and nothing else can stay.
   */
  async forget(name: PublishedEventName, subject: EventSubject): Promise<void> {
    this.mustBeInTransaction(name);
    await this.outbox.forget(name, subject);
  }

  private mustBeInTransaction(name: PublishedEventName): void {
    if (this.database.inTransaction) return;
    throw new RangeError(
      `The event ${name} has to be published or removed in the transaction of its change.`,
    );
  }
}
