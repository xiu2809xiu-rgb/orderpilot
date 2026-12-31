import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoEmail } from "../../src/auth/demo-accounts.js";
import { DomainError } from "../../src/common/domain-error.js";
import { Database } from "../../src/database/database.js";
import type { OrderActor } from "../../src/modules/workflows/domain/order-state-machine.js";
import { SPR_FLOW } from "../../src/modules/workflows/domain/spr-flow.js";
import { SprStateMachine } from "../../src/modules/workflows/domain/spr-state-machine.js";
import {
  stockSprOf,
  type SprSubmission,
} from "../../src/modules/workflows/domain/stock-spr.js";
import { OrderWorkflowRepository } from "../../src/modules/workflows/order-workflow.repository.js";
import { SprRecordRepository } from "../../src/modules/workflows/spr-record.repository.js";
import { StockSprRepository } from "../../src/modules/workflows/stock-spr.repository.js";
import { UserRepository } from "../../src/users/user.repository.js";
import { resetTestData, testConfig } from "../support/reset.js";
import { createTestContext, type TestContext } from "../support/test-app.js";

const MIGRATION_SQL = readFileSync(
  new URL(
    "../../prisma/migrations/20270101040000_workflows_stock_purchase_flow/migration.sql",
    import.meta.url,
  ),
  "utf8",
);

const machine = new SprStateMachine();
type Person = OrderActor & { kind: "user" };

let clock = Date.parse("2027-01-01T02:00:00.000Z");
/** A later moment each time, so that the events have one certain order. */
function tick(): Date {
  clock += 1000;
  return new Date(clock);
}

describe("an SPR's own record, against the real database (#251, point 1)", () => {
  let t: TestContext;
  let database: Database;
  let sprs: StockSprRepository;
  let raiser: Person;
  let coordinator: Person;
  let approver: Person;
  let serial = 0;

  /** A new number, far above what the seed takes, so that no test depends on another's. */
  function recordNo(): string {
    serial += 1;
    return `SPR-20270101-${String(7000 + serial)}`;
  }

  function submission(changes: Partial<SprSubmission> = {}): SprSubmission {
    return {
      submissionNo: 1,
      submittedBy: {
        userId: raiser.userId,
        name: raiser.name,
        role: "PRODUCT_MANAGER",
      },
      submittedAt: new Date("2027-01-01T02:00:00.000Z"),
      item: { no: "I-0008", description: "Synthetic power bank" },
      vendor: { no: "V-0001", name: "Synthetic vendor" },
      quantity: "150",
      unitCost: "16.52",
      currencyCode: "USD",
      reason: "Half a month of cover left",
      neededBy: "2027-01-20",
      stock: {
        inventory: "20",
        qtyOnSalesOrder: "20",
        qtyOnPurchOrder: "22",
        runRate3m: "41.7",
        monthsOfCover: "0.5",
        readAt: new Date("2027-01-01T01:30:00.000Z"),
      },
      origins: { vendor: "default", quantity: "suggested", neededBy: "person" },
      ...changes,
    };
  }

  async function submitted(no = recordNo()): Promise<string> {
    await sprs.insert(
      no,
      machine.start(raiser, tick()),
      stockSprOf(submission()),
    );
    return no;
  }

  async function read(no: string) {
    const stored = await sprs.find(no);
    if (!stored) throw new Error(`${no} is not stored`);
    return stored;
  }

  beforeAll(async () => {
    await resetTestData();
    t = await createTestContext();
    database = t.app.get(Database);
    sprs = t.app.get(StockSprRepository);
    const users = t.app.get(UserRepository);
    const personOf = async (
      role: "PRODUCT_MANAGER" | "SUPPORT" | "APPROVER",
    ): Promise<Person> => {
      const user = await users.findByEmail(demoEmail(role));
      if (!user) throw new Error(`No demo ${role}`);
      return { kind: "user", userId: user.id, name: user.displayName, role };
    };
    raiser = await personOf("PRODUCT_MANAGER");
    coordinator = await personOf("SUPPORT");
    approver = await personOf("APPROVER");
  });
  afterAll(async () => {
    await t.close();
    await resetTestData();
  });

  it("comes back as it was submitted, with the coordinator", async () => {
    const no = await submitted();
    const stored = await read(no);

    expect(stored.recordNo).toBe(no);
    expect(stored.state).toMatchObject({
      status: "WithCoordinator",
      raisedByUserId: raiser.userId,
      decidedByUserId: null,
    });
    expect(stored.spr).toEqual(stockSprOf(submission()));
  });

  it("runs on the SPR's own flow, under its own number, with one event", async () => {
    const no = await submitted();
    const row = await database.client.workflowInstance.findFirstOrThrow({
      where: { orderRef: no },
      include: { definition: true, records: true, events: true },
    });
    expect(row.definition.key).toBe("stock-purchase");
    expect(row.status).toBe("WithCoordinator");
    expect(row.currentStep).toBe("routed");
    expect(row.records.map((record) => record.recordNo)).toEqual([no]);
    expect(row.events).toHaveLength(1);
    expect(row.events[0]).toMatchObject({
      type: "SUBMITTED",
      fromStatus: null,
      toStatus: "WithCoordinator",
      actorUserId: raiser.userId,
    });
  });

  it("holds no cost in its event or its instance, which more roles read than the record", async () => {
    const no = await submitted();
    const { events, facts } =
      await database.client.workflowInstance.findFirstOrThrow({
        where: { orderRef: no },
        select: { facts: true, events: true },
      });
    const text = JSON.stringify({ events, facts });
    expect(text).not.toContain("16.52");
    expect(text).not.toContain("2478");
  });

  it("keeps who routed it and what was decided, move by move", async () => {
    const no = await submitted();
    const first = await read(no);
    const routedAt = tick();
    const routed = {
      byUserId: coordinator.userId,
      by: coordinator.name,
      at: routedAt.toISOString(),
    };
    await expect(
      sprs.save(
        first,
        machine.apply(first.state, { type: "ROUTED" }, coordinator, routedAt),
        { ...first.spr, routed },
      ),
    ).resolves.toBe(true);

    const second = await read(no);
    expect(second.state.status).toBe("WithApprovers");
    expect(second.spr).toEqual({ ...first.spr, routed });

    const decidedAt = tick();
    const decision = {
      outcome: "rejected" as const,
      byUserId: approver.userId,
      by: approver.name,
      comment: "Cover is enough",
      at: decidedAt.toISOString(),
    };
    await sprs.save(
      second,
      machine.apply(
        second.state,
        { type: "REJECTED", reason: decision.comment },
        approver,
        decidedAt,
      ),
      { ...second.spr, decision },
    );
    const third = await read(no);
    expect(third.state).toMatchObject({
      status: "Rejected",
      decidedByUserId: approver.userId,
    });
    expect(third.spr).toMatchObject({ routed, decision });

    const events = await database.client.workflowEvent.findMany({
      where: { instance: { orderRef: no } },
      orderBy: { occurredAt: "asc" },
      select: { type: true, data: true },
    });
    expect(events.map((event) => event.type)).toEqual([
      "SUBMITTED",
      "ROUTED",
      "REJECTED",
    ]);
    expect(events[2]?.data).toEqual({ reason: "Cover is enough" });
  });

  it("takes a corrected SPR under the same number, as a new round", async () => {
    const no = await submitted();
    const first = await read(no);
    const routed = machine.apply(
      first.state,
      { type: "ROUTED" },
      coordinator,
      tick(),
    );
    await sprs.save(first, routed, first.spr);
    const second = await read(no);
    const rejected = machine.apply(
      second.state,
      { type: "REJECTED", reason: "Too many" },
      approver,
      tick(),
    );
    await sprs.save(second, rejected, second.spr);

    const third = await read(no);
    const corrected = stockSprOf(
      submission({ submissionNo: 2, quantity: "80" }),
    );
    await sprs.save(
      third,
      machine.apply(third.state, { type: "SUBMITTED" }, raiser, tick()),
      corrected,
    );

    const again = await read(no);
    expect(again.state).toMatchObject({
      status: "WithCoordinator",
      decidedByUserId: null,
    });
    expect(again.spr).toEqual(corrected);
    expect(again.spr.amount).toBe("1321.60");
    await expect(
      database.client.workflowRecord.count({ where: { recordNo: no } }),
    ).resolves.toBe(1);
  });

  it("says when an SPR is over, and that it is not while someone holds it", async () => {
    const no = await submitted();
    const stored = await read(no);
    const completedAt = async () =>
      (
        await database.client.workflowInstance.findFirstOrThrow({
          where: { orderRef: no },
        })
      ).completedAt;
    await expect(completedAt()).resolves.toBeNull();
    const at = tick();
    await sprs.save(
      stored,
      machine.apply(
        stored.state,
        { type: "WITHDRAWN", reason: "Raised twice" },
        raiser,
        at,
      ),
      stored.spr,
    );
    await expect(completedAt()).resolves.toEqual(at);
  });

  it("refuses a write from a stale read, and writes nothing of it", async () => {
    const no = await submitted();
    const stale = await read(no);
    const route = () =>
      machine.apply(stale.state, { type: "ROUTED" }, coordinator, tick());

    // Two people press the button on the same page.
    const answers = await Promise.all([
      sprs.save(stale, route(), stale.spr),
      sprs.save(stale, route(), stale.spr),
    ]);
    expect(answers.toSorted()).toEqual([false, true]);

    const late = { ...stale.spr, reason: "A late change" };
    await expect(sprs.save(stale, route(), late)).resolves.toBe(false);
    const now = await read(no);
    expect(now.spr.reason).toBe("Half a month of cover left");
    await expect(
      database.client.workflowEvent.count({
        where: { instance: { orderRef: no } },
      }),
    ).resolves.toBe(2);
  });

  it("refuses a number that is taken, by an SPR of its own or by a sample", async () => {
    const taken = await submitted();
    const sample = await database.client.workflowRecord.findFirstOrThrow({
      where: {
        recordType: "SPR",
        recordNo: { not: { startsWith: "SPR-20270101-7" } },
      },
    });
    for (const no of [taken, sample.recordNo]) {
      const error: unknown = await submitted(no).catch(
        (thrown: unknown) => thrown,
      );
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe("CONFLICT");
    }
    // The sample's number is refused before anything of the new SPR is kept.
    await expect(
      database.client.workflowInstance.count({
        where: { orderRef: sample.recordNo },
      }),
    ).resolves.toBe(0);
  });

  it("refuses a taken number without spoiling the transaction it was called in", async () => {
    const taken = await submitted();
    // As P-60 will call it: a refused key would abort everything it wrote.
    const after = await database.transaction(async () => {
      await expect(submitted(taken)).rejects.toThrow(DomainError);
      return database.client.workflowRecord.count({
        where: { recordNo: taken },
      });
    });
    expect(after).toBe(1);
  });

  it("goes when the transaction it was called in is rolled back", async () => {
    const no = recordNo();
    await expect(
      database.transaction(async () => {
        await submitted(no);
        throw new Error("the caller's own write failed");
      }),
    ).rejects.toThrow("the caller's own write failed");
    await expect(sprs.find(no)).resolves.toBeNull();
    await expect(
      database.client.workflowInstance.count({ where: { orderRef: no } }),
    ).resolves.toBe(0);
  });

  it("does not know a sample, whose record belongs to its order", async () => {
    const sample = await database.client.workflowRecord.findFirstOrThrow({
      where: { recordType: "SPR", instance: { status: "AwaitingSpr" } },
    });
    await expect(sprs.find(sample.recordNo)).resolves.toBeNull();
    await expect(sprs.find("SPR-20270101-9999")).resolves.toBeNull();
  });

  it("is no order: neither the order's machine nor the samples' approvals see it", async () => {
    const no = await submitted();
    const orders = t.app.get(OrderWorkflowRepository);
    await expect(orders.find(no)).resolves.toBeNull();
    const samples = await t.app.get(SprRecordRepository).awaitingDecision();
    expect(samples.map((spr) => spr.orderRef)).not.toContain(no);
  });

  it("fails loudly on a damaged record, and does not pass it off as a missing one", async () => {
    const no = await submitted();
    await database.client.workflowRecord.update({
      where: { recordNo: no },
      data: { data: { amount: "not a number" } },
    });
    await expect(sprs.find(no)).rejects.toThrow();
  });
});

describe("the SPR flow's definition, which a release brings without a seed (ADR 0086)", () => {
  let client: pg.Client;

  beforeAll(async () => {
    await resetTestData({ seed: false });
    client = new pg.Client({ connectionString: testConfig().database.url });
    await client.connect();
  });
  afterAll(async () => {
    await client.end();
    await resetTestData();
  });

  async function definitions() {
    const { rows } = await client.query<Record<string, unknown>>(
      `SELECT "id", "key", "version", "name", "description", "config", "active"
       FROM "WorkflowDefinition" WHERE "key" = 'stock-purchase'`,
    );
    return rows;
  }

  it("is the same row from the migration and from the seed, whichever comes first", async () => {
    await expect(definitions()).resolves.toEqual([]);
    await client.query(MIGRATION_SQL);
    const expected = [
      {
        id: SPR_FLOW.id,
        key: SPR_FLOW.key,
        version: SPR_FLOW.version,
        name: SPR_FLOW.name,
        description: SPR_FLOW.description,
        config: SPR_FLOW.config,
        active: true,
      },
    ];
    await expect(definitions()).resolves.toEqual(expected);

    // Then the seed, as on a server that is seeded after its release.
    await resetTestData();
    await expect(definitions()).resolves.toEqual(expected);
    // And the migration on a database that the seed already filled.
    await client.query(MIGRATION_SQL);
    await expect(definitions()).resolves.toEqual(expected);
  });
});
