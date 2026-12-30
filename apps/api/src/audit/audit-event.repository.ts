import { Inject, Injectable } from "@nestjs/common";
import {
  REFUSAL_ACTION_SUFFIXES,
  type AuditEvent,
  type PageQuery,
  type StoredAuditActor,
  type StoredAuditEvent,
  type StoredRole,
} from "@orderpilot/shared";
import { BaseRepository, type Page } from "../common/repository.js";
import { Database } from "../database/database.js";
import { Prisma } from "../generated/prisma/client.js";
import type { AuditEvent as AuditEventRow } from "../generated/prisma/client.js";

/** One fixed number names the audit chain's advisory lock. */
const CHAIN_LOCK_KEY = 7_340_289_113_070_251n;

/** What a search narrows the trail by. Every field is optional and they combine with "and". */
export interface AuditSearch {
  readonly actorKind?: "user" | "system" | "ai";
  readonly actorUserId?: string;
  readonly role?: StoredRole;
  /** An action that starts with this text. */
  readonly action?: string;
  readonly entityType?: string;
  readonly entityId?: string;
  readonly from?: Date;
  readonly to?: Date;
  readonly refusalsOnly?: boolean;
  /** Leaves refusals out: a record's operation log is what was done to it, not what was refused. */
  readonly withoutRefusals?: boolean;
  /** Words in the summary, ignoring case, or a whole trace ID, such as one quoted from a refusal. */
  readonly search?: string;
  /** The first and last sequence to include, both inclusive (F-9's events around a break). */
  readonly sequenceFrom?: number;
  readonly sequenceTo?: number;
}

/** An event with its place in the chain, which the viewer shows. */
export interface AuditRecord {
  readonly sequence: number;
  readonly event: StoredAuditEvent;
}

/** The only place the audit table is read or written. */
@Injectable()
export class AuditEventRepository extends BaseRepository<
  StoredAuditEvent,
  string
> {
  protected readonly entityName = "Audit event";

  constructor(@Inject(Database) private readonly database: Database) {
    super();
  }

  /**
   * Takes the chain lock until the surrounding transaction ends. Appends queue
   * up behind it, so each event reads the true previous hash. Call it inside a
   * transaction: outside one, the lock would drop at once.
   *
   * pg_advisory_xact_lock returns void, which $queryRaw cannot read back, so
   * it is selected from instead of called.
   */
  async lockChain(): Promise<void> {
    await this.database.client
      .$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(${CHAIN_LOCK_KEY})`;
  }

  async lastHash(): Promise<string | null> {
    const last = await this.database.client.auditEvent.findFirst({
      orderBy: { sequence: "desc" },
      select: { hash: true },
    });
    return last?.hash ?? null;
  }

  async insert(event: AuditEvent): Promise<StoredAuditEvent> {
    const row = await this.database.client.auditEvent.create({
      data: {
        id: event.id,
        occurredAt: new Date(event.occurredAt),
        actorKind: event.actor.kind,
        actorUserId: event.actor.kind === "user" ? event.actor.userId : null,
        actorRole: event.actor.kind === "user" ? event.actor.role : null,
        actorLabel:
          event.actor.kind === "system"
            ? event.actor.name
            : event.actor.kind === "ai"
              ? event.actor.model
              : null,
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId,
        summary: event.summary,
        changes:
          (event.changes as Prisma.InputJsonObject | null) ?? Prisma.DbNull,
        ip: event.ip,
        traceId: event.traceId,
        prevHash: event.prevHash,
        hash: event.hash,
      },
    });
    return toEvent(row);
  }

  async findById(id: string): Promise<StoredAuditEvent | null> {
    const row = await this.database.client.auditEvent.findUnique({
      where: { id },
    });
    return row ? toEvent(row) : null;
  }

  /** Newest first. */
  async list(query: PageQuery): Promise<Page<StoredAuditEvent>> {
    const [rows, total] = await Promise.all([
      this.database.client.auditEvent.findMany({
        orderBy: { sequence: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.database.client.auditEvent.count(),
    ]);
    return this.toPage(rows.map(toEvent), total, query);
  }

  /** Newest first, narrowed by the filters. Read-only: the viewer never writes. */
  async search(
    filters: AuditSearch,
    query: PageQuery,
  ): Promise<Page<AuditRecord>> {
    const where = toWhere(filters);
    const [rows, total] = await Promise.all([
      this.database.client.auditEvent.findMany({
        where,
        orderBy: { sequence: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.database.client.auditEvent.count({ where }),
    ]);
    return {
      items: rows.map(toRecord),
      meta: { page: query.page, pageSize: query.pageSize, total },
    };
  }

  async findRecordById(id: string): Promise<AuditRecord | null> {
    const row = await this.database.client.auditEvent.findUnique({
      where: { id },
    });
    return row ? toRecord(row) : null;
  }

  /** The newest sequence, or null for an empty trail. */
  async lastSequence(): Promise<number | null> {
    const last = await this.database.client.auditEvent.findFirst({
      orderBy: { sequence: "desc" },
      select: { sequence: true },
    });
    return last ? Number(last.sequence) : null;
  }

  async sequenceOf(id: string): Promise<number | null> {
    const row = await this.database.client.auditEvent.findUnique({
      where: { id },
      select: { sequence: true },
    });
    return row ? Number(row.sequence) : null;
  }

  /** The newest sequence below this one, or null when there is none. */
  async sequenceBefore(sequence: number): Promise<number | null> {
    const row = await this.database.client.auditEvent.findFirst({
      where: { sequence: { lt: BigInt(sequence) } },
      orderBy: { sequence: "desc" },
      select: { sequence: true },
    });
    return row ? Number(row.sequence) : null;
  }

  /**
   * Each person who appears in the trail as an actor, once. Grouped in the
   * database on the actor's index, so the trail is not read row by row.
   */
  async actorUserIds(): Promise<string[]> {
    const rows = await this.database.client.auditEvent.groupBy({
      by: ["actorUserId"],
      where: { actorUserId: { not: null } },
    });
    return rows.flatMap((row) => (row.actorUserId ? [row.actorUserId] : []));
  }

  /** Each action name in the trail, once, in order, from the action's index. */
  async actionNames(): Promise<string[]> {
    const rows = await this.database.client.auditEvent.groupBy({
      by: ["action"],
      orderBy: { action: "asc" },
    });
    return rows.map((row) => row.action);
  }

  async existsByAction(action: string): Promise<boolean> {
    const count = await this.database.client.auditEvent.count({
      where: { action },
      take: 1,
    });
    return count > 0;
  }

  /** When this last happened, or null when it never did. */
  async lastTimeOf(action: string): Promise<Date | null> {
    const last = await this.database.client.auditEvent.findFirst({
      where: { action },
      orderBy: { sequence: "desc" },
      select: { occurredAt: true },
    });
    return last?.occurredAt ?? null;
  }

  /** The whole trail, oldest first, a batch at a time. */
  async *readChain(batchSize = 500): AsyncGenerator<StoredAuditEvent> {
    let after: bigint | null = null;
    for (;;) {
      const rows: AuditEventRow[] =
        await this.database.client.auditEvent.findMany({
          where: after === null ? {} : { sequence: { gt: after } },
          orderBy: { sequence: "asc" },
          take: batchSize,
        });
      for (const row of rows) yield toEvent(row);
      const last = rows.at(-1);
      if (!last || rows.length < batchSize) return;
      after = last.sequence;
    }
  }
}

function toWhere(filters: AuditSearch): Prisma.AuditEventWhereInput {
  const range =
    filters.from || filters.to
      ? {
          occurredAt: {
            ...(filters.from ? { gte: filters.from } : {}),
            ...(filters.to ? { lte: filters.to } : {}),
          },
        }
      : {};
  const sequence =
    filters.sequenceFrom !== undefined || filters.sequenceTo !== undefined
      ? {
          sequence: {
            ...(filters.sequenceFrom !== undefined
              ? { gte: BigInt(filters.sequenceFrom) }
              : {}),
            ...(filters.sequenceTo !== undefined
              ? { lte: BigInt(filters.sequenceTo) }
              : {}),
          },
        }
      : {};
  return {
    ...(filters.actorKind ? { actorKind: filters.actorKind } : {}),
    ...(filters.actorUserId ? { actorUserId: filters.actorUserId } : {}),
    ...(filters.role ? { actorRole: filters.role } : {}),
    ...(filters.action ? { action: { startsWith: filters.action } } : {}),
    ...(filters.entityType ? { entityType: filters.entityType } : {}),
    ...(filters.entityId ? { entityId: filters.entityId } : {}),
    // Inside AND, so it cannot replace the OR that refusalsOnly sets: an
    // auditor ticks Refusals only and pastes the trace ID a refusal quoted.
    ...(filters.search
      ? {
          AND: [
            {
              OR: [
                { summary: { contains: filters.search, mode: "insensitive" } },
                { traceId: { equals: filters.search, mode: "insensitive" } },
              ],
            },
          ],
        }
      : {}),
    ...(filters.refusalsOnly
      ? {
          OR: REFUSAL_ACTION_SUFFIXES.map((suffix) => ({
            action: { endsWith: suffix },
          })),
        }
      : {}),
    ...(filters.withoutRefusals
      ? {
          NOT: REFUSAL_ACTION_SUFFIXES.map((suffix) => ({
            action: { endsWith: suffix },
          })),
        }
      : {}),
    ...range,
    ...sequence,
  };
}

function toRecord(row: AuditEventRow): AuditRecord {
  return { sequence: Number(row.sequence), event: toEvent(row) };
}

function toActor(row: AuditEventRow): StoredAuditActor {
  switch (row.actorKind) {
    case "user":
      if (row.actorUserId === null || row.actorRole === null) {
        throw new Error(`Audit event ${row.id} has a user actor with no user`);
      }
      return { kind: "user", userId: row.actorUserId, role: row.actorRole };
    case "ai":
      return { kind: "ai", model: row.actorLabel ?? "unknown" };
    default:
      return { kind: "system", name: row.actorLabel ?? "unknown" };
  }
}

function toEvent(row: AuditEventRow): StoredAuditEvent {
  return {
    id: row.id,
    occurredAt: row.occurredAt.toISOString(),
    actor: toActor(row),
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    summary: row.summary,
    changes: row.changes as Record<string, unknown> | null,
    ip: row.ip,
    traceId: row.traceId,
    prevHash: row.prevHash,
    hash: row.hash,
  };
}
