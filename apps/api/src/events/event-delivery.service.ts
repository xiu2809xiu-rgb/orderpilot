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
  HANDLING_LIMIT_MS,
  KEEP_DELIVERED_MS,
  waitAfterFailures,
  waitForCompleter,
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

/** What one run has found out, so that the next event does not pay for it again. */
interface DeliveryRun {
  /** The events whose completer failed in this run. */
  readonly notCompleted: Set<PublishedEventName>;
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

  /**
   * Delivers everything that is due, or stops early when `goOn` says so.
   * Answers how many events are done.
   *
   * An event gets one try in a run: what becomes due while the run is on is
   * left to the next one. Without that, a few slow events that fail would be
   * due again before the run is past them, and it would never end.
   */
  async deliverDue(goOn: () => boolean = () => true): Promise<number> {
    const startedAt = this.clock.now();
    const run: DeliveryRun = { notCompleted: new Set() };
    let delivered = 0;
    while (goOn()) {
      const until = later(this.clock.now(), CLAIM_MS);
      const id = await this.outbox.claimNext(startedAt, until);
      if (id === null) break;
      if (await this.deliver(id, run)) delivered += 1;
    }
    return delivered;
  }

  /** Removes what was delivered a week ago. */
  async cleanUp(): Promise<number> {
    return this.outbox.removeDeliveredBefore(
      later(this.clock.now(), -KEEP_DELIVERED_MS),
    );
  }

  /** True when the event has reached every handler. */
  private async deliver(id: string, run: DeliveryRun): Promise<boolean> {
    const found = await this.outbox.find(id);
    // Its record was deleted after the claim, and the event with it.
    if (found === null) return false;
    const stored =
      found.completedAt === null ? await this.complete(found, run) : found;
    if (stored === null) return false;
    const event = await this.eventOf(stored);
    if (event === null) return false;
    const failures = await this.handToAll(event, stored);
    if (failures.length > 0) {
      await this.tryAgain(stored, failures[0], waitAfterFailures);
      return false;
    }
    return this.outbox.markDelivered(id, this.clock.now());
  }

  /** The event as its schema reads it. Null for one that does not fit it, which waits like any failure. */
  private async eventOf(
    stored: StoredEvent,
  ): Promise<EventOf<PublishedEventName> | null> {
    try {
      return this.read(publishedEventNameSchema.parse(stored.name), stored);
    } catch (error) {
      this.logger.error(
        this.about(stored, { errorName: errorNameOf(error) }),
        "A stored event does not fit its schema, so no handler can be given it; it will be tried again",
      );
      await this.tryAgain(stored, error, waitAfterFailures);
      return null;
    }
  }

  /**
   * The event with nothing missing, or null when it has to wait.
   *
   * One failure ends the asking for this run. The other system is most likely
   * away for the next event too, and one that hangs would cost a time limit for
   * each of them while the events that need no answer wait behind. Those not
   * asked are due again in a minute.
   */
  private async complete(
    stored: StoredEvent,
    run: DeliveryRun,
  ): Promise<StoredEvent | null> {
    const event = await this.eventOf(stored);
    if (event === null || run.notCompleted.has(event.name)) return null;
    let data: EventData<PublishedEventName>;
    try {
      data = await this.askCompleter(event.name, event.data);
    } catch (error) {
      run.notCompleted.add(event.name);
      this.logger.error(
        this.about(stored, { errorName: errorNameOf(error) }),
        "An event could not be completed; it waits and will be tried again",
      );
      await this.tryAgain(stored, error, waitForCompleter);
      return null;
    }
    await this.outbox.complete(stored.id, data, this.clock.now());
    // Read again: another run may have stored its answer first, and that one counts.
    return this.outbox.find(stored.id);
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

  /** Every handler of the event gets it, even when one before it fails. Answers one error for each that did. */
  private async handToAll<Name extends PublishedEventName>(
    event: EventOf<Name>,
    stored: StoredEvent,
  ): Promise<unknown[]> {
    const failures: unknown[] = [];
    for (const handler of this.handlers.of(event.name)) {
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
    await this.database.transaction(
      async () => {
        const start = await this.outbox.startHandling(
          event.id,
          handler.name,
          this.clock.now(),
        );
        if (start !== "start") return;
        const work = await withDeadline(
          handler.handle(event),
          HANDLER_LIMIT_MS,
        );
        // Thrown inside the transaction, so what it did until now is undone.
        if (!work.done) throw new EventWorkTooSlowError(handler.name);
        await this.outbox.finishHandling(
          event.id,
          handler.name,
          this.clock.now(),
        );
      },
      { timeoutMs: HANDLING_LIMIT_MS },
    );
  }

  private async tryAgain(
    stored: StoredEvent,
    error: unknown,
    waitAfter: (failures: number) => number,
  ): Promise<void> {
    const attempts = stored.attempts + 1;
    await this.outbox.postpone(stored.id, {
      attempts,
      nextAttemptAt: later(this.clock.now(), waitAfter(attempts)),
      lastError: errorNameOf(error),
    });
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
