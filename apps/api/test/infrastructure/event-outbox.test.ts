import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { AuditService } from "../../src/audit/audit.service.js";
import { Database } from "../../src/database/database.js";
import { PrismaService } from "../../src/database/prisma.service.js";
import {
  CLAIM_MS,
  KEEP_DELIVERED_MS,
} from "../../src/events/domain/delivery-policy.js";
import { EventDeliveryService } from "../../src/events/event-delivery.service.js";
import { EventHandlers } from "../../src/events/event-handlers.js";
import { EventPublisher } from "../../src/events/event-publisher.js";
import {
  EVENTS_COMPLETED_LATER,
  type EventHandler,
} from "../../src/events/event-types.js";
import type { EventWakeUp } from "../../src/events/event-wake-up.js";
import {
  OutboxRepository,
  type HandlingStart,
} from "../../src/events/outbox.repository.js";
import {
  confirmedData,
  door,
  EVENT_NOW,
  MovableClock,
  reopenedData,
  stillWaits,
} from "../support/events.js";
import { resetTestData } from "../support/reset.js";
import {
  createTestApp,
  createTestContext,
  type TestApp,
  type TestContext,
} from "../support/test-app.js";

// P-15 (ADR 0111): what only a real PostgreSQL can show of the outbox. The
// commit it shares with the change, two runs at once, a run that dies, and the
// locks between a handler and whoever deletes its record. Synthetic data only.

const MINUTE = 60_000;
const documentId = (n: number): string =>
  `0198f2c8-0000-7000-8000-${String(n).padStart(12, "0")}`;

describe("the outbox in PostgreSQL", () => {
  let t: TestContext;
  let database: Database;
  let outbox: OutboxRepository;
  let audit: AuditService;
  let prisma: PrismaService;
  let clock: MovableClock;
  const send = vi.fn(() => Promise.resolve());

  beforeAll(async () => {
    t = await createTestContext();
    database = t.app.get(Database);
    outbox = t.app.get(OutboxRepository);
    audit = t.app.get(AuditService);
    prisma = t.app.get(PrismaService);
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetTestData({ seed: false });
    clock = new MovableClock();
    send.mockClear();
  });

  const publisher = () =>
    new EventPublisher(
      database,
      outbox,
      { send } as unknown as EventWakeUp,
      clock,
    );
  /** A `document.reopened` about document `n`, in the transaction that is open. */
  const publish = (n: number, revision = 1) =>
    publisher().publish({
      name: "document.reopened",
      subject: { type: "document", id: documentId(n) },
      revision,
      data: reopenedData({
        documentId: documentId(n),
        documentVersion: revision,
      }),
      occurredAt: EVENT_NOW,
      actorUserId: null,
      traceId: `trace-${String(n)}-${String(revision)}`,
    });
  const publishAlone = (n: number, revision = 1) =>
    database.transaction(() => publish(n, revision));

  /** Something a change or a handler writes: a row that rolls back with it. */
  const write = (what: string, about: string) =>
    audit.record({
      actor: { kind: "system", name: "test" },
      action: what,
      entityType: "test",
      entityId: about,
      summary: "Synthetic: a test wrote this.",
      traceId: "test",
    });
  const written = async (what: string): Promise<string[]> =>
    (
      await prisma.client.auditEvent.findMany({
        where: { action: what },
        orderBy: { sequence: "asc" },
      })
    ).map((row) => row.entityId);

  /** A handler of `document.reopened` that writes one row for each event, then does what the test adds. */
  const handler = (
    name: string,
    then: (key: string) => Promise<void> = () => Promise.resolve(),
  ): EventHandler<"document.reopened"> => ({
    name,
    event: "document.reopened",
    handle: async (event) => {
      const key = `${event.subject.id}:${String(event.data.documentVersion)}`;
      await write(name, key);
      await then(key);
    },
  });
  /** A run of the delivery with its own list of handlers, as another process has. */
  const deliveryOf = (...all: EventHandler<"document.reopened">[]) => {
    const handlers = new EventHandlers();
    for (const one of all) handlers.register(one);
    return new EventDeliveryService(database, outbox, handlers, clock);
  };
  const keyOf = (n: number, revision = 1) =>
    `${documentId(n)}:${String(revision)}`;
  const onlyRow = async () => {
    const rows = await prisma.client.outboxEvent.findMany();
    expect(rows).toHaveLength(1);
    const [row] = rows;
    if (!row) throw new Error("no event");
    return row;
  };

  it("commits the event with its change, and wakes the delivery after that", async () => {
    let wokenBeforeTheCommit = false;
    await database.transaction(async () => {
      await write("test.change", "a");
      await publish(1);
      wokenBeforeTheCommit = send.mock.calls.length > 0;
    });
    expect(wokenBeforeTheCommit).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await written("test.change")).toEqual(["a"]);
    expect(await onlyRow()).toMatchObject({
      name: "document.reopened",
      idempotencyKey: `document.reopened:${documentId(1)}:1`,
      subjectId: documentId(1),
      attempts: 0,
      deliveredAt: null,
      occurredAt: EVENT_NOW,
      nextAttemptAt: EVENT_NOW,
    });
  });

  it("leaves no event and wakes nobody when the change rolls back", async () => {
    await expect(
      database.transaction(async () => {
        await write("test.change", "a");
        await publish(1);
        throw new Error("the change is refused");
      }),
    ).rejects.toThrow("the change is refused");
    expect(await prisma.client.outboxEvent.count()).toBe(0);
    expect(await written("test.change")).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it("stores the same event once, and the change that repeats it still commits", async () => {
    await publishAlone(1);
    await database.transaction(async () => {
      await publish(1);
      // PostgreSQL would refuse this if the repeat had ended the transaction.
      await write("test.change", "second");
    });
    await onlyRow();
    expect(await written("test.change")).toEqual(["second"]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("delivers an event whose wake-up was lost, once", async () => {
    await publishAlone(1);
    const delivery = deliveryOf(handler("test.first"), handler("test.second"));
    expect(await delivery.deliverDue()).toBe(1);
    expect(await delivery.deliverDue()).toBe(0);
    expect(await written("test.first")).toEqual([keyOf(1)]);
    expect(await written("test.second")).toEqual([keyOf(1)]);
    expect((await onlyRow()).deliveredAt).toEqual(EVENT_NOW);
    expect(
      (await prisma.client.eventDelivery.findMany()).map((d) => d.handler),
    ).toEqual(expect.arrayContaining(["test.first", "test.second"]));
  });

  it("gives every handler each event once when two runs work at the same time", async () => {
    const events = Array.from({ length: 12 }, (_, i) => i + 1);
    for (const n of events) await publishAlone(n);
    // Neither run goes on before the other has claimed an event of its own.
    const both = [door(), door()] as const;
    const run = (mine: 0 | 1) => {
      const first = handler("test.first");
      let begun = false;
      return deliveryOf(
        {
          ...first,
          // Before it writes: the audit writer holds one lock for all until the commit.
          handle: async (event) => {
            if (!begun) {
              begun = true;
              both[mine].open();
              await both[mine === 0 ? 1 : 0].opened;
            }
            await first.handle(event);
          },
        },
        handler("test.second"),
      ).deliverDue();
    };
    const counts = await Promise.all([run(0), run(1)]);
    expect(counts[0] + counts[1]).toBe(12);
    expect(Math.min(...counts)).toBeGreaterThan(0);
    const all = events.map((n) => keyOf(n));
    expect((await written("test.first")).sort()).toEqual(all);
    expect((await written("test.second")).sort()).toEqual(all);
  });

  it("undoes what a failing handler wrote, and tries only that one again a minute later", async () => {
    await publishAlone(1);
    let broken = true;
    const delivery = deliveryOf(
      handler("test.broken", () =>
        broken
          ? Promise.reject(new TypeError("a secret in a message"))
          : Promise.resolve(),
      ),
      handler("test.sound"),
    );
    expect(await delivery.deliverDue()).toBe(0);
    expect(await written("test.broken")).toEqual([]);
    expect(await written("test.sound")).toEqual([keyOf(1)]);
    expect(await onlyRow()).toMatchObject({
      attempts: 1,
      lastError: "TypeError",
      deliveredAt: null,
      nextAttemptAt: new Date(EVENT_NOW.getTime() + MINUTE),
    });

    broken = false;
    clock.forward(MINUTE - 1);
    expect(await delivery.deliverDue()).toBe(0);
    expect(await written("test.broken")).toEqual([]);
    clock.forward(1);
    expect(await delivery.deliverDue()).toBe(1);
    expect(await written("test.broken")).toEqual([keyOf(1)]);
    expect(await written("test.sound")).toEqual([keyOf(1)]);
  });

  it("counts a handler that caught a database error as failed, because PostgreSQL has undone its work", async () => {
    await publishAlone(1);
    let broken = true;
    const delivery = deliveryOf(
      handler("test.careless", async () => {
        if (!broken) return;
        const noSuchEvent = documentId(99);
        await database.client.eventDelivery
          .create({
            data: { eventId: noSuchEvent, handler: "x", handledAt: EVENT_NOW },
          })
          .catch(() => undefined);
      }),
    );
    expect(await delivery.deliverDue()).toBe(0);
    expect(await onlyRow()).toMatchObject({ attempts: 1, deliveredAt: null });
    expect(await written("test.careless")).toEqual([]);

    broken = false;
    clock.forward(MINUTE);
    expect(await delivery.deliverDue()).toBe(1);
    expect(await written("test.careless")).toEqual([keyOf(1)]);
  });

  it("gives an event one try in a run, even when it is due again before the run has ended", async () => {
    await publishAlone(1);
    await publishAlone(2);
    const tried: string[] = [];
    const delivery = deliveryOf({
      name: "test.slow",
      event: "document.reopened",
      handle: (event) => {
        tried.push(event.subject.id);
        // Longer than the wait after a first failure.
        clock.forward(MINUTE + 1);
        return Promise.reject(new Error("not yet"));
      },
    });
    let turns = 0;
    expect(await delivery.deliverDue(() => (turns += 1) <= 10)).toBe(0);
    expect(tried).toEqual([documentId(1), documentId(2)]);
  });

  it("holds back the later events of a record while an earlier one waits, and lets the other records go on", async () => {
    await publishAlone(1, 1);
    await publishAlone(1, 2);
    await publishAlone(2, 1);
    await publishAlone(1, 3);
    let broken = true;
    const delivery = deliveryOf(
      handler("test.handled", (key) =>
        broken && key === keyOf(1, 1)
          ? Promise.reject(new Error("not yet"))
          : Promise.resolve(),
      ),
    );
    expect(await delivery.deliverDue()).toBe(1);
    expect(await written("test.handled")).toEqual([keyOf(2, 1)]);
    broken = false;
    clock.forward(MINUTE);
    expect(await delivery.deliverDue()).toBe(3);
    expect(await written("test.handled")).toEqual([
      keyOf(2, 1),
      keyOf(1, 1),
      keyOf(1, 2),
      keyOf(1, 3),
    ]);
  });

  it("gives an event back a minute after the run that claimed it died", async () => {
    await publishAlone(1);
    const claimedUntil = new Date(EVENT_NOW.getTime() + CLAIM_MS);
    expect(await outbox.claimNext(EVENT_NOW, claimedUntil)).toBe(
      (await onlyRow()).id,
    );
    const delivery = deliveryOf(handler("test.handled"));
    expect(await delivery.deliverDue()).toBe(0);
    clock.forward(CLAIM_MS - 1);
    expect(await delivery.deliverDue()).toBe(0);
    clock.forward(1);
    expect(await delivery.deliverDue()).toBe(1);
    expect(await written("test.handled")).toEqual([keyOf(1)]);
    // A run that died is no failed try, so the event does not wait longer for it.
    expect((await onlyRow()).attempts).toBe(0);
  });

  it("leaves an event to the handler that still works on it, even when the claim has run out", async () => {
    await publishAlone(1);
    const working = door();
    const goOn = door();
    const slow = deliveryOf(
      handler("test.handled", async () => {
        working.open();
        await goOn.opened;
      }),
    ).deliverDue();
    await working.opened;
    clock.forward(CLAIM_MS + 1);
    expect(await deliveryOf(handler("test.handled")).deliverDue()).toBe(0);
    goOn.open();
    expect(await slow).toBe(1);
    expect(await written("test.handled")).toEqual([keyOf(1)]);
  });

  it.each<{ first: string; commits: boolean; second: HandlingStart }>([
    { first: "commits", commits: true, second: "handled" },
    { first: "rolls back", commits: false, second: "start" },
  ])(
    'lets a second run wait for the first at the same handler: "$second" once the first $first',
    async ({ commits, second }) => {
      await publishAlone(1);
      const { id } = await onlyRow();
      const start = () => outbox.startHandling(id, "test.handler", EVENT_NOW);
      const noted = door();
      const goOn = door();
      const one = database.transaction(async () => {
        expect(await start()).toBe("start");
        noted.open();
        await goOn.opened;
        if (!commits) throw new Error("the first run fails");
      });
      const oneEnds = commits
        ? expect(one).resolves.toBeUndefined()
        : expect(one).rejects.toThrow("the first run fails");
      await noted.opened;
      const other = database.transaction(start);
      expect(await stillWaits(other)).toBe(true);
      goOn.open();
      await oneEnds;
      expect(await other).toBe(second);
    },
  );

  it("removes the events of one name about one record, with their notes, and leaves the rest", async () => {
    const confirmed = (n: number, revision: number) =>
      database.transaction(() =>
        publisher().publish({
          name: "document.confirmed",
          subject: { type: "document", id: documentId(n) },
          revision,
          data: confirmedData({
            documentId: documentId(n),
            documentVersion: revision,
          }),
          occurredAt: EVENT_NOW,
          actorUserId: null,
          traceId: "trace-confirmed",
        }),
      );
    await confirmed(1, 4);
    const { id: erased } = await onlyRow();
    await database.transaction(() =>
      outbox.startHandling(erased, "test.handler", EVENT_NOW),
    );
    await publishAlone(1, 4);
    await confirmed(1, 6);
    await confirmed(2, 4);
    expect(await prisma.client.eventDelivery.count()).toBe(1);

    await database.transaction(() =>
      publisher().forget("document.confirmed", {
        type: "document",
        id: documentId(1),
      }),
    );
    const left = await prisma.client.outboxEvent.findMany({
      orderBy: { sequence: "asc" },
    });
    expect(left.map((row) => row.idempotencyKey)).toEqual([
      `document.reopened:${documentId(1)}:4`,
      `document.confirmed:${documentId(2)}:4`,
    ]);
    expect(await prisma.client.eventDelivery.count()).toBe(0);
    // A run that had read the event before it was erased gives it to nobody.
    expect(
      await database.transaction(() =>
        outbox.startHandling(erased, "test.other", EVENT_NOW),
      ),
    ).toBe("gone");
  });

  const documentOne = { type: "document", id: documentId(1) };

  it("makes whoever erases a record wait for a handler that has started with its event", async () => {
    await publishAlone(1);
    const working = door();
    const goOn = door();
    const run = deliveryOf(
      handler("test.handled", async () => {
        working.open();
        await goOn.opened;
      }),
    ).deliverDue();
    await working.opened;
    let handlersAreDone = false;
    const erase = database.transaction(async () => {
      await publisher().waitForHandlers("document.reopened", documentOne);
      handlersAreDone = true;
      await publisher().forget("document.reopened", documentOne);
    });
    expect(await stillWaits(erase)).toBe(true);
    expect(handlersAreDone).toBe(false);
    goOn.open();
    await Promise.all([run, erase]);
    expect(await prisma.client.outboxEvent.count()).toBe(0);
    expect(await written("test.handled")).toEqual([keyOf(1)]);
  });

  it.each<{ ends: string; erases: boolean; handler: HandlingStart }>([
    { ends: "erases it", erases: true, handler: "gone" },
    { ends: "leaves it", erases: false, handler: "start" },
  ])(
    'lets no handler start while a record may be erased: "$handler" once that $ends',
    async ({ erases, handler: found }) => {
      await publishAlone(1);
      const { id } = await onlyRow();
      const held = door();
      const goOn = door();
      const erase = database.transaction(async () => {
        await publisher().waitForHandlers("document.reopened", documentOne);
        held.open();
        await goOn.opened;
        if (erases) await publisher().forget("document.reopened", documentOne);
      });
      await held.opened;
      const start = database.transaction(() =>
        outbox.startHandling(id, "test.handler", EVENT_NOW),
      );
      expect(await stillWaits(start)).toBe(true);
      goOn.open();
      await erase;
      expect(await start).toBe(found);
    },
  );

  it("keeps a delivered event for 7 days, and one that waits for as long as it waits", async () => {
    await publishAlone(1);
    const delivery = deliveryOf(
      handler("test.handled", (key) =>
        key === keyOf(2)
          ? Promise.reject(new Error("never works"))
          : Promise.resolve(),
      ),
    );
    await publishAlone(2);
    expect(await delivery.deliverDue()).toBe(1);
    clock.forward(KEEP_DELIVERED_MS);
    expect(await delivery.cleanUp()).toBe(0);
    clock.forward(1);
    expect(await delivery.cleanUp()).toBe(1);
    expect((await onlyRow()).subjectId).toBe(documentId(2));
    expect(await prisma.client.eventDelivery.count()).toBe(0);
  });

  it("keeps the first answer of a completer when two runs both ask for one", async () => {
    await publishAlone(1);
    const { id } = await onlyRow();
    await prisma.client.outboxEvent.update({
      where: { id },
      data: { completedAt: null },
    });
    await outbox.complete(id, { answer: "first" }, EVENT_NOW);
    await outbox.complete(id, { answer: "second" }, EVENT_NOW);
    expect((await outbox.find(id))?.data).toEqual({ answer: "first" });
  });

  it("has a completer for every event that needs one before it is delivered", () => {
    const handlers = t.app.get(EventHandlers);
    expect(EVENTS_COMPLETED_LATER).toEqual(["document.confirmed"]);
    for (const name of EVENTS_COMPLETED_LATER) {
      expect(handlers.completerOf(name), name).not.toBeNull();
    }
  });
});

describe("the delivery in the running API", () => {
  let t: TestApp;

  beforeAll(async () => {
    await resetTestData({ seed: false });
    t = await createTestApp({ EVENT_DELIVERY_ENABLED: "true" });
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("hands an event over soon after its commit, long before the sweep of the next minute", async () => {
    const seen: string[] = [];
    t.app.get(EventHandlers).register({
      name: "test.seen",
      event: "document.reopened",
      handle: (event) => {
        seen.push(event.traceId);
        return Promise.resolve();
      },
    });
    const publish = (n: number) =>
      t.app.get(Database).transaction(() =>
        t.app.get(EventPublisher).publish({
          name: "document.reopened",
          subject: { type: "document", id: documentId(n) },
          revision: 1,
          data: reopenedData({ documentId: documentId(n) }),
          occurredAt: new Date(),
          actorUserId: null,
          traceId: `trace-${String(n)}`,
        }),
      );
    // The sweep at start-up may take the first one. Only a wake-up can bring the second this soon.
    await publish(1);
    await vi.waitFor(
      () => {
        expect(seen).toEqual(["trace-1"]);
      },
      { timeout: 10_000, interval: 50 },
    );
    await publish(2);
    await vi.waitFor(
      () => {
        expect(seen).toEqual(["trace-1", "trace-2"]);
      },
      { timeout: 10_000, interval: 50 },
    );
  }, 30_000);
});
