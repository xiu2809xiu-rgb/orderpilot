import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  EVENT_DATA_SCHEMAS,
  publishedEventNameSchema,
  type EventData,
  type EventOf,
  type PublishedEventName,
} from "@orderpilot/shared";
import { Clock } from "../common/clock.js";
import { withDeadline } from "../common/deadline.js";
import { errorNameOf } from "../common/error-name.js";
import { Database } from "../database/database.js";
import {
  CLAIM_MS,
  COMPLETER_LIMIT_MS,
  HANDLER_LIMIT_MS,
  KEEP_DELIVERED_MS,
  waitAfterFailures,
} from "./domain/delivery-policy.js";
import { EventHandlers } from "./event-handlers.js";
import type { EventCompleter, EventHandler } from "./event-types.js";
import { OutboxRepository, type StoredEvent } from "./outbox.repository.js";

/** A handler or a completer that did not finish within its limit. */
export class EventWorkTooSlowError extends Error {
  constructor(what: string) {
    super(`${what} did not finish in time.`);
    this.name = "EventWorkTooSlowError";
  }
}

const later = (from: Date, ms: number): Date => new Date(from.getTime() + ms);

/**
 * Hands the events in the outbox to their handlers (P-15, ADR 0111).
 *
 * A run takes one due event after the other until none is left. Two runs at
 * once are safe: each event is claimed by one of them, and should both still
 * reach the same handler, the note it writes lets only one of them work.
 */
@Injectable()
export class EventDeliveryService {
  private readonly logger = new Logger(EventDeliveryService.name);

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(OutboxRepository) private readonly outbox: OutboxRepository,
    @Inject(EventHandlers) private readonly handlers: EventHandlers,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** Delivers everything that is due, or stops early when `goOn` says so. Answers how many events are done. */
  async deliverDue(goOn: () => boolean = () => true): Promise<number> {
    let delivered = 0;
    while (goOn()) {
      const now = this.clock.now();
      const id = await this.outbox.claimNext(now, later(now, CLAIM_MS));
      if (id === null) break;
      if (await this.deliver(id)) delivered += 1;
    }
    return delivered;
  }

  /** Removes what was delivered a week ago. */
  async cleanUp(): Promise<number> {
    return this.outbox.removeDeliveredBefore(
      later(this.clock.now(), -KEEP_DELIVERED_MS),
    );
  }

  /** True when the event reached every handler. */
  private async deliver(id: string): Promise<boolean> {
    const stored = await this.outbox.find(id);
    // Its record was deleted after the claim, and the event with it.
    if (stored === null) return false;
    const failures = await this.failuresOf(stored);
    if (failures === "waits") return false;
    const [first] = failures;
    if (first === undefined) {
      return this.outbox.markDelivered(id, this.clock.now());
    }
    const attempts = stored.attempts + 1;
    await this.outbox.postpone(id, {
      attempts,
      nextAttemptAt: later(this.clock.now(), waitAfterFailures(attempts)),
      lastError: errorNameOf(first),
    });
    return false;
  }

  /** What went wrong in this run: nothing, one error for each handler that failed, or an event that cannot be handed out yet. */
  private async failuresOf(stored: StoredEvent): Promise<unknown[] | "waits"> {
    let name: PublishedEventName;
    let event: EventOf<PublishedEventName>;
    try {
      name = publishedEventNameSchema.parse(stored.name);
      event = this.read(name, stored);
    } catch (error) {
      this.logger.error(
        this.about(stored, { errorName: errorNameOf(error) }),
        "A stored event does not fit its schema, so no handler can be given it; it will be tried again",
      );
      return [error];
    }
    if (stored.completedAt === null) {
      const completed = await this.completed(stored, event);
      if (completed === null) return "waits";
      event = completed;
    }
    const failures: unknown[] = [];
    for (const handler of this.handlers.of(name)) {
      try {
        await this.hand(event, handler);
      } catch (error) {
        this.logger.error(
          this.about(stored, {
            handler: handler.name,
            errorName: errorNameOf(error),
          }),
          "An event handler failed; it will be tried again",
        );
        failures.push(error);
      }
    }
    return failures;
  }

  /** One handler, in one transaction with the note that it ran. */
  private async hand<Name extends PublishedEventName>(
    event: EventOf<Name>,
    handler: EventHandler<Name>,
  ): Promise<void> {
    const limit = handler.timeoutMs ?? HANDLER_LIMIT_MS;
    await this.database.transaction(
      async () => {
        const start = await this.outbox.startHandling(
          event.id,
          handler.name,
          this.clock.now(),
        );
        if (start !== "start") return;
        const work = await withDeadline(handler.handle(event), limit);
        // Thrown inside the transaction, so what it did until now is undone.
        if (!work.done) throw new EventWorkTooSlowError(handler.name);
      },
      // Room for the note and the commit: the limit above ends the work first.
      { timeoutMs: limit * 2 },
    );
  }

  /**
   * The event with nothing missing. Null when it has to wait because its
   * completer could not answer: the claim runs out in a minute, and the next
   * run asks again. That is no failed try, so the wait never grows.
   */
  private async completed<Name extends PublishedEventName>(
    stored: StoredEvent,
    event: EventOf<Name>,
  ): Promise<EventOf<Name> | null> {
    let data: EventData<Name>;
    try {
      data = await this.askCompleter(event.name, event.data);
    } catch (error) {
      this.logger.error(
        this.about(stored, { errorName: errorNameOf(error) }),
        "An event could not be completed; it waits and will be tried again",
      );
      return null;
    }
    await this.outbox.complete(stored.id, data, this.clock.now());
    // Read again: another run may have stored its answer first, and that one counts.
    const again = await this.outbox.find(stored.id);
    return again?.completedAt ? this.read(event.name, again) : null;
  }

  private async askCompleter<Name extends PublishedEventName>(
    name: Name,
    data: EventData<Name>,
  ): Promise<EventData<Name>> {
    const completer: EventCompleter<Name> | null =
      this.handlers.completerOf(name);
    if (completer === null) {
      throw new RangeError(`The event ${name} has no completer.`);
    }
    const answer = await withDeadline(
      completer.complete(data),
      COMPLETER_LIMIT_MS,
    );
    if (!answer.done) throw new EventWorkTooSlowError(`Completing ${name}`);
    return EVENT_DATA_SCHEMAS[name].parse(answer.value);
  }

  private read<Name extends PublishedEventName>(
    name: Name,
    stored: StoredEvent,
  ): EventOf<Name> {
    return {
      id: stored.id,
      name,
      occurredAt: stored.occurredAt.toISOString(),
      idempotencyKey: stored.idempotencyKey,
      traceId: stored.traceId,
      subject: { type: stored.subjectType, id: stored.subjectId },
      actorUserId: stored.actorUserId,
      data: EVENT_DATA_SCHEMAS[name].parse(stored.data),
    };
  }

  /** What a log line may say of an event: ids and names, never its data. */
  private about(
    stored: StoredEvent,
    extra: Readonly<Record<string, string>>,
  ): Record<string, unknown> {
    return {
      traceId: stored.traceId,
      eventId: stored.id,
      event: stored.name,
      subject: { type: stored.subjectType, id: stored.subjectId },
      attempts: stored.attempts,
      ...extra,
    };
  }
}
