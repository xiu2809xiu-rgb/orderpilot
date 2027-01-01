import { Inject, Injectable } from "@nestjs/common";
import {
  decimalStringSchema,
  FIELD_ORIGINS,
  roleSchema,
  SPR_DECISIONS,
  sprBasisSchema,
} from "@orderpilot/shared";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../common/domain-error.js";
import { Database } from "../../database/database.js";
import { Prisma } from "../../generated/prisma/client.js";
import { actorLabelOf } from "./domain/order-state-machine.js";
import { SPR_FLOW } from "./domain/spr-flow.js";
import {
  SPR_FLOW_STATUSES,
  sprWaitingOnOf,
  type SprEvent,
  type SprSnapshot,
  type SprTransitionResult,
} from "./domain/spr-state-machine.js";
import type { StockSpr } from "./domain/stock-spr.js";

const originSchema = z.enum(FIELD_ORIGINS);
const actedSchema = z.object({
  byUserId: z.uuid(),
  by: z.string().min(1),
  at: z.iso.datetime(),
});

const stockSprSchema = z.object({
  submissionNo: z.int().min(1),
  submittedBy: z.object({
    userId: z.uuid(),
    name: z.string().min(1),
    role: roleSchema,
  }),
  submittedAt: z.iso.datetime(),
  item: z.object({ no: z.string().min(1), description: z.string().min(1) }),
  vendor: z.object({ no: z.string().min(1), name: z.string().min(1) }),
  quantity: decimalStringSchema,
  unitCost: decimalStringSchema,
  currencyCode: z.string().length(3),
  amount: decimalStringSchema,
  reason: z.string().min(1),
  neededBy: z.iso.date(),
  basis: sprBasisSchema,
  stockReadAt: z.iso.datetime(),
  origins: z.object({
    vendor: originSchema,
    quantity: originSchema,
    neededBy: originSchema,
  }),
  routed: actedSchema.nullable(),
  decision: actedSchema
    .extend({ outcome: z.enum(SPR_DECISIONS), comment: z.string() })
    .nullable(),
}) satisfies z.ZodType<StockSpr>;

const stateSchema = z.object({
  status: z.enum(SPR_FLOW_STATUSES),
  raisedByUserId: z.uuid(),
  decidedByUserId: z.uuid().nullable(),
  enteredAt: z.iso.datetime(),
}) satisfies z.ZodType<SprSnapshot>;

const SPR_TYPE = "SPR";

export interface StoredStockSpr {
  /** The workflow instance's id. */
  readonly id: string;
  readonly recordNo: string;
  /** Counts writes, so two moves on one SPR never both win. */
  readonly version: number;
  readonly state: SprSnapshot;
  readonly spr: StockSpr;
}

/** An SPR's state without its record, and when its open step is due. */
export interface StockSprState {
  readonly recordNo: string;
  readonly state: SprSnapshot;
  /** Null once nothing is left to do. */
  readonly dueAt: Date | null;
}

/**
 * The SPRs raised from stock: each one's workflow, which is its own, and its
 * record. A move writes both together, under the one version check. The samples'
 * SPRs belong to an order and are `SprRecordRepository`'s; this never reads them.
 */
@Injectable()
export class StockSprRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  /** Null for a number nobody submitted, and for a sample's. Damage throws. */
  async find(recordNo: string): Promise<StoredStockSpr | null> {
    const row = await this.database.client.workflowRecord.findFirst({
      where: {
        recordNo,
        recordType: SPR_TYPE,
        instance: { definition: { key: SPR_FLOW.key } },
      },
      select: {
        recordNo: true,
        data: true,
        instance: {
          select: { id: true, version: true, status: true, facts: true },
        },
      },
    });
    if (!row?.instance) return null;
    const { id, version, status, facts } = row.instance;
    return {
      id,
      recordNo: row.recordNo,
      version,
      state: stateOf(status, facts),
      spr: stockSprSchema.parse(row.data),
    };
  }

  /**
   * Where these SPRs are, and when the open step of each is due. It reads no
   * record, so no cost. A number `find` does not know is left out.
   */
  async findStates(recordNos: readonly string[]): Promise<StockSprState[]> {
    const rows = await this.database.client.workflowInstance.findMany({
      where: {
        orderRef: { in: [...recordNos] },
        definition: { key: SPR_FLOW.key },
      },
      select: {
        orderRef: true,
        status: true,
        facts: true,
        // One at most: an SPR waits on one thing at a time.
        tasks: { where: { status: "OPEN" }, select: { dueAt: true } },
      },
    });
    return rows.map(({ orderRef, status, facts, tasks }) => ({
      recordNo: orderRef,
      state: stateOf(status, facts),
      dueAt: tasks[0]?.dueAt ?? null,
    }));
  }

  /** Stores a new SPR. A number that is taken, by a sample too, is refused. */
  async insert(
    recordNo: string,
    { state, event }: SprTransitionResult,
    spr: StockSpr,
  ): Promise<void> {
    await this.database.transaction(async () => {
      const client = this.database.client;
      // Read first: a unique key that refuses would abort the caller's transaction.
      const taken = await client.workflowRecord.count({ where: { recordNo } });
      if (taken > 0) throw takenBy(recordNo);
      const definition = await client.workflowDefinition.findUnique({
        where: {
          key_version: { key: SPR_FLOW.key, version: SPR_FLOW.version },
        },
        select: { id: true },
      });
      if (!definition) throw new NotFoundError("The SPR flow's definition");
      try {
        const { id } = await client.workflowInstance.create({
          data: {
            definitionId: definition.id,
            orderRef: recordNo,
            ...statusOf(state),
            startedAt: event.at,
            records: {
              create: { recordNo, recordType: SPR_TYPE, data: dataOf(spr) },
            },
          },
          select: { id: true },
        });
        await this.insertEvent(id, recordNo, event);
      } catch (error) {
        // Two submissions of one number at the same moment: the key decides.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          throw takenBy(recordNo);
        }
        throw error;
      }
    });
  }

  /**
   * Writes a move, its event and the record as it now is, only if nobody has
   * moved the SPR since it was read. False when someone has, with nothing written.
   */
  async save(
    stored: Pick<StoredStockSpr, "id" | "recordNo" | "version">,
    { state, event, waitingOn }: SprTransitionResult,
    spr: StockSpr,
  ): Promise<boolean> {
    return this.database.transaction(async () => {
      const client = this.database.client;
      const { count } = await client.workflowInstance.updateMany({
        where: { id: stored.id, version: stored.version },
        data: {
          ...statusOf(state),
          version: { increment: 1 },
          completedAt: waitingOn === null ? event.at : null,
        },
      });
      if (count === 0) return false;
      await client.workflowRecord.update({
        where: { recordNo: stored.recordNo },
        data: { data: dataOf(spr) },
      });
      await this.insertEvent(stored.id, stored.recordNo, event);
      return true;
    });
  }

  /** The event names no cost or amount: more roles read an event than an SPR. */
  private async insertEvent(
    instanceId: string,
    recordNo: string,
    event: SprEvent,
  ): Promise<void> {
    await this.database.client.workflowEvent.create({
      data: {
        instanceId,
        type: event.type,
        fromStatus: event.from,
        toStatus: event.to,
        actorKind: event.actor.kind,
        actorUserId: event.actor.kind === "user" ? event.actor.userId : null,
        actorName: event.actor.name,
        summary: `${actorLabelOf(event.actor)}: ${event.type} on ${recordNo}, ${event.from ?? "new"} to ${event.to}`,
        data:
          event.reason === null ? Prisma.JsonNull : { reason: event.reason },
        occurredAt: event.at,
      },
    });
  }
}

function takenBy(recordNo: string): ConflictError {
  return new ConflictError(`The number ${recordNo} is already in use.`);
}

function stateOf(status: string, facts: Prisma.JsonValue): SprSnapshot {
  const kept = z.record(z.string(), z.unknown()).parse(facts);
  return stateSchema.parse({ ...kept, status });
}

function statusOf(state: SprSnapshot) {
  const { status, raisedByUserId, decidedByUserId, enteredAt } = state;
  return {
    status,
    currentStep: sprWaitingOnOf(state)?.step ?? null,
    facts: { raisedByUserId, decidedByUserId, enteredAt },
  };
}

function dataOf(given: StockSpr): Prisma.InputJsonObject {
  // What could not be read back is never stored: it would break the SPR for good.
  const spr = stockSprSchema.parse(given);
  return {
    submissionNo: spr.submissionNo,
    submittedBy: { ...spr.submittedBy },
    submittedAt: spr.submittedAt,
    item: { ...spr.item },
    vendor: { ...spr.vendor },
    quantity: spr.quantity,
    unitCost: spr.unitCost,
    currencyCode: spr.currencyCode,
    amount: spr.amount,
    reason: spr.reason,
    neededBy: spr.neededBy,
    basis: { ...spr.basis },
    stockReadAt: spr.stockReadAt,
    origins: { ...spr.origins },
    routed: spr.routed && { ...spr.routed },
    decision: spr.decision && { ...spr.decision },
  };
}
