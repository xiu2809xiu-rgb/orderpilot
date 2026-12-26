import type {
  EventData,
  EventOf,
  PublishedEventName,
} from "@orderpilot/shared";

/** The record an event is about, such as { type: "document", id }. */
export interface EventSubject {
  readonly type: string;
  readonly id: string;
}

/** What a service hands to the publisher, inside the transaction of its change. */
export interface EventToPublish<Name extends PublishedEventName> {
  readonly name: Name;
  readonly subject: EventSubject;
  /**
   * What tells this event from an earlier one of the same name about the same
   * record: the version the change gave it, for example. The same name, record
   * and revision published twice is one event.
   */
  readonly revision: number;
  readonly data: EventData<Name>;
  readonly occurredAt: Date;
  /** Null when no person did it. */
  readonly actorUserId: string | null;
  readonly traceId: string;
}

/**
 * What a module does when an event happens. It runs in a transaction of its
 * own, together with the note that it ran, so its effect commits once.
 *
 * It writes to our own database and does nothing slower: a model, a mail or
 * another system is a row and a job, added with `Database.afterCommit`. It
 * never locks the record the event is about, because whoever deletes that
 * record holds its lock while it waits for the event.
 */
export interface EventHandler<
  Name extends PublishedEventName = PublishedEventName,
> {
  /**
   * Stored with every event it handled, such as "checks.document-confirmed".
   * It is one of a kind and never changes: a new name is a new handler, which
   * would get the events still waiting a second time.
   */
  readonly name: string;
  readonly event: Name;
  /** How long one run may take before it is rolled back and tried again. */
  readonly timeoutMs?: number;
  handle(event: EventOf<Name>): Promise<void>;
}

/**
 * Fills in what the publisher could not know without waiting for another
 * system. It runs before the first handler and outside a transaction, and its
 * answer is stored once, so that every handler sees the same one. When the
 * other system cannot answer it throws, and the event waits.
 */
export interface EventCompleter<
  Name extends PublishedEventName = PublishedEventName,
> {
  readonly event: Name;
  complete(data: EventData<Name>): Promise<EventData<Name>>;
}

/** The events a completer has to fill in before anyone sees them. */
export const EVENTS_COMPLETED_LATER: readonly PublishedEventName[] = [
  "document.confirmed",
];
