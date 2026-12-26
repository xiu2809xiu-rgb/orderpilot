import { Inject, Injectable } from "@nestjs/common";
import type { PublishedEventName } from "@orderpilot/shared";
import { Database } from "../database/database.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { EventSubject } from "./event-types.js";

/** A new row. `completedAt` is null for an event that a completer has to fill in first. */
export interface NewOutboxEvent {
  readonly name: PublishedEventName;
  readonly idempotencyKey: string;
  readonly subject: EventSubject;
  readonly actorUserId: string | null;
  readonly traceId: string;
  readonly occurredAt: Date;
  readonly data: Readonly<Record<string, unknown>>;
  readonly completedAt: Date | null;
  /** The first moment a run may deliver it. */
  readonly dueAt: Date;
}

/** A row as it is read back. The name and the data are plain JSON until the delivery has parsed them. */
export interface StoredEvent {
  readonly id: string;
  readonly name: string;
  readonly idempotencyKey: string;
  readonly subjectType: string;
  readonly subjectId: string;
  readonly actorUserId: string | null;
  readonly traceId: string;
  readonly occurredAt: Date;
  readonly data: unknown;
  readonly completedAt: Date | null;
  readonly attempts: number;
}

/** What a handler finds when it wants to start. */
export type HandlingStart = "start" | "handled" | "gone";

/**
 * The only place the two outbox tables are read or written (P-15, ADR 0111).
 * It goes through `Database.client`, so an event published in a transaction is
 * part of it, and so is the note that a handler ran.
 */
@Injectable()
export class OutboxRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  /** Stores the event. False when this one is stored already: its key is taken. */
  async add(event: NewOutboxEvent): Promise<boolean> {
    const { count } = await this.database.client.outboxEvent.createMany({
      data: [
        {
          name: event.name,
          idempotencyKey: event.idempotencyKey,
          subjectType: event.subject.type,
          subjectId: event.subject.id,
          actorUserId: event.actorUserId,
          traceId: event.traceId,
          occurredAt: event.occurredAt,
          data: event.data as Prisma.InputJsonObject,
          completedAt: event.completedAt,
          nextAttemptAt: event.dueAt,
        },
      ],
      skipDuplicates: true,
    });
    return count === 1;
  }

  /**
   * Claims the oldest event that is due and answers its id, or null when none
   * is. The claim is its next attempt moved to `until`: no lock is held while
   * the event is handled, and a run that dies gives it back by doing nothing.
   *
   * An event with an older one about the same record still waiting is not due,
   * so the events of one record are delivered in the order they happened.
   */
  async claimNext(now: Date, until: Date): Promise<string | null> {
    const rows = await this.database.client.$queryRaw<{ id: string }[]>`
      UPDATE "OutboxEvent"
      SET "nextAttemptAt" = ${until}
      WHERE "id" = (
        SELECT e."id"
        FROM "OutboxEvent" AS e
        WHERE e."deliveredAt" IS NULL
          AND e."nextAttemptAt" <= ${now}
          AND NOT EXISTS (
            SELECT 1
            FROM "OutboxEvent" AS older
            WHERE older."subjectType" = e."subjectType"
              AND older."subjectId" = e."subjectId"
              AND older."sequence" < e."sequence"
              AND older."deliveredAt" IS NULL
          )
        ORDER BY e."sequence"
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING "id"`;
    return rows[0]?.id ?? null;
  }

  async find(id: string): Promise<StoredEvent | null> {
    return this.database.client.outboxEvent.findUnique({ where: { id } });
  }

  /** Stores what the completer found. The first answer stays, so two runs at once end with one. */
  async complete(
    id: string,
    data: Readonly<Record<string, unknown>>,
    at: Date,
  ): Promise<void> {
    await this.database.client.outboxEvent.updateMany({
      where: { id, completedAt: null },
      data: { data: data as Prisma.InputJsonObject, completedAt: at },
    });
  }

  /**
   * Notes that a handler has this event, in the handler's own transaction and
   * before its work, so the note and the work commit or roll back together. A
   * second run of the same handler waits here for the first, then finds it
   * handled.
   *
   * The key lock keeps the event in place until the handler is done. "gone" is
   * an event that was erased with its record, or delivered, since it was read.
   */
  async startHandling(
    eventId: string,
    handler: string,
    at: Date,
  ): Promise<HandlingStart> {
    const client = this.database.client;
    const waiting = await client.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "OutboxEvent"
      WHERE "id" = ${eventId}::uuid AND "deliveredAt" IS NULL
      FOR KEY SHARE`;
    if (waiting.length === 0) return "gone";
    const { count } = await client.eventDelivery.createMany({
      data: [{ eventId, handler, handledAt: at }],
      skipDuplicates: true,
    });
    return count === 1 ? "start" : "handled";
  }

  /** True when this call is the one that delivered it. */
  async markDelivered(id: string, at: Date): Promise<boolean> {
    const { count } = await this.database.client.outboxEvent.updateMany({
      where: { id, deliveredAt: null },
      data: { deliveredAt: at },
    });
    return count === 1;
  }

  async postpone(
    id: string,
    after: {
      readonly attempts: number;
      readonly nextAttemptAt: Date;
      readonly lastError: string;
    },
  ): Promise<void> {
    await this.database.client.outboxEvent.updateMany({
      where: { id, deliveredAt: null },
      data: { ...after },
    });
  }

  /** Removes every event of one name about one record, delivered or not. */
  async forget(
    name: PublishedEventName,
    subject: EventSubject,
  ): Promise<number> {
    const { count } = await this.database.client.outboxEvent.deleteMany({
      where: { name, subjectType: subject.type, subjectId: subject.id },
    });
    return count;
  }

  /** Removes the events delivered before `at`. One that still waits is never removed, however old it is. */
  async removeDeliveredBefore(at: Date): Promise<number> {
    const { count } = await this.database.client.outboxEvent.deleteMany({
      where: { deliveredAt: { lt: at } },
    });
    return count;
  }
}
