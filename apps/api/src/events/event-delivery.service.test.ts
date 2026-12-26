import { Logger } from "@nestjs/common";
import type { PublishedEventName } from "@orderpilot/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  confirmedData,
  DOCUMENT_ID,
  EVENT_NOW,
  MovableClock,
  PERSON_ID,
  reopenedData,
} from "../../test/support/events.js";
import type { Database } from "../database/database.js";
import { HANDLER_LIMIT_MS } from "./domain/delivery-policy.js";
import { EventDeliveryService } from "./event-delivery.service.js";
import { EventHandlers } from "./event-handlers.js";
import type { EventCompleter, EventHandler } from "./event-types.js";
import type { OutboxRepository, StoredEvent } from "./outbox.repository.js";

const MINUTE = 60_000;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Row = StoredEvent & {
  nextAttemptAt: Date;
  lastError: string | null;
  deliveredAt: Date | null;
};

const row = (change: Partial<Row> = {}): Row => ({
  id: "event-1",
  name: "document.reopened",
  idempotencyKey: `document.reopened:${DOCUMENT_ID}:4`,
  subjectType: "document",
  subjectId: DOCUMENT_ID,
  actorUserId: PERSON_ID,
  traceId: "trace-1",
  occurredAt: EVENT_NOW,
  data: reopenedData(),
  completedAt: EVENT_NOW,
  attempts: 0,
  nextAttemptAt: EVENT_NOW,
  lastError: null,
  deliveredAt: null,
  ...change,
});

/**
 * An outbox in memory that keeps the promises the delivery builds on, so these
 * tests are about the delivery. That PostgreSQL keeps them too, with several
 * runs at once, is test/infrastructure/event-outbox.test.ts.
 */
function setup(stored: Row[]) {
  const rows = new Map(stored.map((r) => [r.id, { ...r }]));
  let notes = new Set<string>();
  const change = (id: string, to: Partial<Row>) => {
    const found = rows.get(id);
    if (found) rows.set(id, { ...found, ...to });
    return Promise.resolve();
  };
  const outbox = {
    claimNext: vi.fn((dueBy: Date, until: Date) => {
      const due = [...rows.values()].find(
        (r) => r.deliveredAt === null && r.nextAttemptAt <= dueBy,
      );
      if (due) void change(due.id, { nextAttemptAt: until });
      return Promise.resolve(due?.id ?? null);
    }),
    find: vi.fn((id: string) => Promise.resolve(rows.get(id) ?? null)),
    complete: vi.fn((id: string, data: unknown, at: Date) =>
      rows.get(id)?.completedAt === null
        ? change(id, { data, completedAt: at, attempts: 0, lastError: null })
        : Promise.resolve(),
    ),
    startHandling: vi.fn((id: string, handler: string) => {
      const note = `${id} ${handler}`;
      if (notes.has(note)) return Promise.resolve("handled");
      notes.add(note);
      return Promise.resolve("start");
    }),
    finishHandling: vi.fn(() => Promise.resolve()),
    markDelivered: vi.fn(async (id: string, at: Date) => {
      await change(id, { deliveredAt: at });
      return true;
    }),
    postpone: vi.fn((id: string, to: Partial<Row>) => change(id, to)),
    removeDeliveredBefore: vi.fn(() => Promise.resolve(3)),
  };
  const database = {
    transaction: async (work: () => Promise<unknown>) => {
      const before = new Set(notes);
      try {
        return await work();
      } catch (error) {
        notes = before;
        throw error;
      }
    },
  };
  const handlers = new EventHandlers();
  const clock = new MovableClock();
  const service = new EventDeliveryService(
    database as unknown as Database,
    outbox as unknown as OutboxRepository,
    handlers,
    clock,
  );
  const error = vi
    .spyOn(Logger.prototype, "error")
    .mockImplementation(() => undefined);
  const now = (id = "event-1") => rows.get(id);
  return { service, handlers, outbox, clock, rows, now, error };
}

/** A handler that does what the test says, one entry for each time it runs. */
function handlerOf<Name extends PublishedEventName>(
  name: string,
  event: Name,
  runs: (() => Promise<void>)[] = [],
) {
  const handle = vi.fn(() => (runs.shift() ?? (() => Promise.resolve()))());
  return { name, event, handle } satisfies EventHandler<Name>;
}

const fails = () => Promise.reject(new TypeError("PO-IN-4807 is in this text"));

describe("EventDeliveryService.deliverDue", () => {
  it("hands the event to every handler of its name, then marks it delivered", async () => {
    const t = setup([row()]);
    const first = handlerOf("checks.first", "document.reopened");
    const second = handlerOf("tracker.second", "document.reopened");
    const other = handlerOf("checks.other", "check.completed");
    for (const one of [first, second, other]) t.handlers.register(one);

    await expect(t.service.deliverDue()).resolves.toBe(1);
    const event = {
      id: "event-1",
      name: "document.reopened",
      occurredAt: EVENT_NOW.toISOString(),
      idempotencyKey: `document.reopened:${DOCUMENT_ID}:4`,
      traceId: "trace-1",
      subject: { type: "document", id: DOCUMENT_ID },
      actorUserId: PERSON_ID,
      data: reopenedData(),
    };
    expect(first.handle).toHaveBeenCalledExactlyOnceWith(event);
    expect(second.handle).toHaveBeenCalledExactlyOnceWith(event);
    expect(other.handle).not.toHaveBeenCalled();
    expect(t.now()?.deliveredAt).toEqual(EVENT_NOW);
    await expect(t.service.deliverDue()).resolves.toBe(0);
    expect(first.handle).toHaveBeenCalledTimes(1);
  });

  it("is done at once with an event nobody asked for", async () => {
    const t = setup([row()]);
    await expect(t.service.deliverDue()).resolves.toBe(1);
    expect(t.now()?.deliveredAt).toEqual(EVENT_NOW);
  });

  it("takes one event after the other until none is due, and stops when it is told to", async () => {
    const all = setup([row(), row({ id: "event-2" }), row({ id: "event-3" })]);
    await expect(all.service.deliverDue()).resolves.toBe(3);

    const some = setup([row(), row({ id: "event-2" }), row({ id: "event-3" })]);
    let left = 2;
    await expect(some.service.deliverDue(() => left-- > 0)).resolves.toBe(2);
    expect(some.now("event-3")?.deliveredAt).toBeNull();
  });

  it("gives an event one try in a run, however long the run takes, so that it ends", async () => {
    const t = setup([row(), row({ id: "event-2" }), row({ id: "event-3" })]);
    // Each try takes a minute, so the first event is due again before the third had its turn.
    const slow = () => {
      t.clock.forward(MINUTE);
      return fails();
    };
    const handler = handlerOf(
      "checks.slow",
      "document.reopened",
      Array.from({ length: 20 }, () => slow),
    );
    t.handlers.register(handler);
    let turns = 0;
    await t.service.deliverDue(() => (turns += 1) <= 15);
    expect(t.outbox.startHandling.mock.calls.map(([id]) => id)).toEqual([
      "event-1",
      "event-2",
      "event-3",
    ]);
  });

  it("goes on to the next event when one was erased with its record after the claim", async () => {
    const t = setup([row(), row({ id: "event-2" })]);
    t.outbox.find.mockResolvedValueOnce(null);
    await expect(t.service.deliverDue()).resolves.toBe(1);
    expect(t.now("event-2")?.deliveredAt).toEqual(EVENT_NOW);
  });
});

describe("a handler that fails", () => {
  it("does not keep the event from the others, and is the only one that runs again", async () => {
    const t = setup([row()]);
    const broken = handlerOf("checks.broken", "document.reopened", [fails]);
    const sound = handlerOf("tracker.sound", "document.reopened");
    t.handlers.register(broken);
    t.handlers.register(sound);

    await expect(t.service.deliverDue()).resolves.toBe(0);
    expect(sound.handle).toHaveBeenCalledTimes(1);
    expect(t.now()).toMatchObject({
      deliveredAt: null,
      attempts: 1,
      lastError: "TypeError",
      nextAttemptAt: new Date(EVENT_NOW.getTime() + MINUTE),
    });

    t.clock.forward(MINUTE - 1);
    await expect(t.service.deliverDue()).resolves.toBe(0);
    expect(broken.handle).toHaveBeenCalledTimes(1);

    t.clock.forward(1);
    await expect(t.service.deliverDue()).resolves.toBe(1);
    expect(broken.handle).toHaveBeenCalledTimes(2);
    expect(sound.handle).toHaveBeenCalledTimes(1);
  });

  it("waits longer after each failed run", async () => {
    const t = setup([row({ attempts: 2 })]);
    t.handlers.register(
      handlerOf("checks.broken", "document.reopened", [fails]),
    );
    await t.service.deliverDue();
    expect(t.now()).toMatchObject({
      attempts: 3,
      nextAttemptAt: new Date(EVENT_NOW.getTime() + 4 * MINUTE),
    });
  });

  it("is logged with its name and the class of the error, never with what the event or the error says", async () => {
    const t = setup([
      row({ data: reopenedData({ orderNo: "SO-20261227-0009" }) }),
    ]);
    t.handlers.register(
      handlerOf("checks.broken", "document.reopened", [fails]),
    );
    await t.service.deliverDue();
    expect(t.error).toHaveBeenCalledTimes(1);
    expect(t.error.mock.calls[0]?.[0]).toEqual({
      traceId: "trace-1",
      eventId: "event-1",
      event: "document.reopened",
      subject: { type: "document", id: DOCUMENT_ID },
      attempts: 0,
      handler: "checks.broken",
      errorName: "TypeError",
    });
    const logged = JSON.stringify(t.error.mock.calls);
    expect(logged).not.toContain("SO-20261227-0009");
    expect(logged).not.toContain("PO-IN-4807");
  });

  it("is ended after its time when it never finishes, and the next one still runs", async () => {
    vi.useFakeTimers();
    const t = setup([row()]);
    const stuck = handlerOf("checks.stuck", "document.reopened", [
      () => new Promise<void>(() => undefined),
    ]);
    const sound = handlerOf("tracker.sound", "document.reopened");
    t.handlers.register(stuck);
    t.handlers.register(sound);

    const run = t.service.deliverDue();
    await vi.advanceTimersByTimeAsync(HANDLER_LIMIT_MS - 1);
    expect(sound.handle).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(run).resolves.toBe(0);
    expect(sound.handle).toHaveBeenCalledTimes(1);
    expect(t.now()).toMatchObject({
      attempts: 1,
      lastError: "EventWorkTooSlowError",
    });
  });

  it("counts as failed when its transaction no longer stands, though it threw nothing itself", async () => {
    const t = setup([row()]);
    const handler = handlerOf("checks.first", "document.reopened");
    t.handlers.register(handler);
    t.outbox.finishHandling.mockRejectedValueOnce(new TypeError("aborted"));
    await expect(t.service.deliverDue()).resolves.toBe(0);
    expect(t.now()).toMatchObject({ attempts: 1, deliveredAt: null });
    t.clock.forward(MINUTE);
    await expect(t.service.deliverDue()).resolves.toBe(1);
    expect(handler.handle).toHaveBeenCalledTimes(2);
  });

  it("counts as failed even when it throws nothing a person could read", async () => {
    const t = setup([row()]);
    t.handlers.register(
      handlerOf("checks.odd", "document.reopened", [
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a handler can do this, and it must not pass for a success
        () => Promise.reject(undefined),
      ]),
    );
    await expect(t.service.deliverDue()).resolves.toBe(0);
    expect(t.now()).toMatchObject({
      attempts: 1,
      lastError: "NonError",
      deliveredAt: null,
    });
  });
});

describe("a stored event that no handler can be given", () => {
  it.each([
    ["whose data does not fit its schema", { data: { documentId: "x" } }],
    ["whose name nobody publishes", { name: "order.created" }],
  ])("%s waits like a failure, and nobody is called", async (_what, change) => {
    const t = setup([row(change)]);
    const handler = handlerOf("checks.first", "document.reopened");
    t.handlers.register(handler);
    await expect(t.service.deliverDue()).resolves.toBe(0);
    expect(handler.handle).not.toHaveBeenCalled();
    expect(t.now()).toMatchObject({ attempts: 1, deliveredAt: null });
    expect(t.error).toHaveBeenCalledTimes(1);
  });
});

describe("an event that is completed later", () => {
  const incomplete = (id = "event-1") =>
    row({
      id,
      name: "document.confirmed",
      data: confirmedData(),
      completedAt: null,
    });
  const found = confirmedData({
    lines: confirmedData().lines.map((line) => ({
      ...line,
      itemNo: "1001",
      matchStatus: "MATCHED" as const,
    })),
  });
  const completerOf = (
    complete: EventCompleter<"document.confirmed">["complete"],
  ) => ({ event: "document.confirmed" as const, complete: vi.fn(complete) });

  it("is stored with the answer once, and the handlers see that", async () => {
    const t = setup([incomplete()]);
    const completer = completerOf(() => Promise.resolve(found));
    const handler = handlerOf("checks.first", "document.confirmed", [fails]);
    t.handlers.completeWith(completer);
    t.handlers.register(handler);

    await t.service.deliverDue();
    expect(completer.complete).toHaveBeenCalledExactlyOnceWith(confirmedData());
    expect(t.now()).toMatchObject({ data: found, completedAt: EVENT_NOW });
    // The handler failed. Its second run gets the stored answer, and the other system is not asked again.
    t.clock.forward(MINUTE);
    await expect(t.service.deliverDue()).resolves.toBe(1);
    expect(completer.complete).toHaveBeenCalledTimes(1);
    for (const call of [1, 2]) {
      expect(handler.handle).toHaveBeenNthCalledWith(
        call,
        expect.objectContaining({ data: found }),
      );
    }
  });

  it("takes the answer another run stored first, so that all handlers see one", async () => {
    const theirs = confirmedData({
      lines: confirmedData().lines.map((line) => ({
        ...line,
        matchStatus: "POSSIBLE" as const,
      })),
    });
    const t = setup([incomplete()]);
    const handler = handlerOf("checks.first", "document.confirmed");
    t.handlers.register(handler);
    t.handlers.completeWith(
      completerOf(async () => {
        await t.outbox.complete("event-1", theirs, EVENT_NOW);
        return found;
      }),
    );
    await t.service.deliverDue();
    expect(handler.handle).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ data: theirs }),
    );
  });

  it.each([
    ["cannot answer", () => Promise.reject(new TypeError("BC is down"))],
    [
      "answers something else",
      () => Promise.resolve(confirmedData({ currency: null })),
    ],
  ])(
    "waits while the completer %s: 1 minute, 2, 4, then 5 each time",
    async (_why, answer) => {
      const t = setup([incomplete()]);
      const completer = completerOf(answer);
      const handler = handlerOf("checks.first", "document.confirmed");
      t.handlers.completeWith(completer);
      t.handlers.register(handler);
      for (const [failed, wait] of [1, 2, 4, 5, 5].entries()) {
        await expect(t.service.deliverDue()).resolves.toBe(0);
        expect(completer.complete).toHaveBeenCalledTimes(failed + 1);
        expect(t.error).toHaveBeenCalledTimes(failed + 1);
        expect(t.now()).toMatchObject({
          attempts: failed + 1,
          completedAt: null,
          data: confirmedData(),
          nextAttemptAt: new Date(t.clock.now().getTime() + wait * MINUTE),
        });
        t.clock.forward(wait * MINUTE);
      }
      expect(handler.handle).not.toHaveBeenCalled();
    },
  );

  it("starts the count again once it is completed, so a handler that fails then waits a minute", async () => {
    const t = setup([{ ...incomplete(), attempts: 6, lastError: "TypeError" }]);
    t.handlers.completeWith(completerOf(() => Promise.resolve(found)));
    t.handlers.register(
      handlerOf("checks.first", "document.confirmed", [fails]),
    );
    await t.service.deliverDue();
    expect(t.now()).toMatchObject({
      attempts: 1,
      nextAttemptAt: new Date(EVENT_NOW.getTime() + MINUTE),
    });
  });

  it("asks a system that hangs once in a run, and lets the events that need no answer go on", async () => {
    const t = setup([
      incomplete("event-1"),
      incomplete("event-2"),
      incomplete("event-3"),
      row({ id: "event-4" }),
    ]);
    // Twenty seconds each: asked for every event, the first would be due again after the third.
    const completer = completerOf(() => {
      t.clock.forward(20_000);
      return Promise.reject(new TypeError("BC is down"));
    });
    t.handlers.completeWith(completer);
    let turns = 0;
    await expect(t.service.deliverDue(() => (turns += 1) <= 15)).resolves.toBe(
      1,
    );
    expect(completer.complete).toHaveBeenCalledTimes(1);
    expect(t.error).toHaveBeenCalledTimes(1);
    expect(t.now("event-4")?.deliveredAt).not.toBeNull();
    // Those that were not asked have not failed, and are due again in a minute.
    for (const id of ["event-2", "event-3"]) {
      expect(t.now(id)).toMatchObject({ attempts: 0, deliveredAt: null });
    }
  });

  it("is not held up for long by another event that can never be completed", async () => {
    const t = setup([incomplete("event-1"), incomplete("event-2")]);
    const never = confirmedData({ orderNo: "SO-20261227-0009" });
    t.rows.set("event-1", { ...incomplete("event-1"), data: never });
    t.handlers.completeWith(
      completerOf((data) =>
        data.orderNo === null ? Promise.resolve(found) : fails(),
      ),
    );
    for (let minute = 0; minute < 3; minute += 1) {
      await t.service.deliverDue();
      t.clock.forward(MINUTE);
    }
    expect(t.now("event-1")?.deliveredAt).toBeNull();
    expect(t.now("event-2")?.deliveredAt).not.toBeNull();
  });

  it("waits, and says so, when no module completes it", async () => {
    const t = setup([incomplete()]);
    const handler = handlerOf("checks.first", "document.confirmed");
    t.handlers.register(handler);
    await expect(t.service.deliverDue()).resolves.toBe(0);
    expect(handler.handle).not.toHaveBeenCalled();
    expect(t.now()?.deliveredAt).toBeNull();
    expect(t.error).toHaveBeenCalledTimes(1);
  });
});

describe("EventDeliveryService.cleanUp", () => {
  it("removes what was delivered more than seven days ago", async () => {
    const t = setup([]);
    await expect(t.service.cleanUp()).resolves.toBe(3);
    expect(t.outbox.removeDeliveredBefore).toHaveBeenCalledExactlyOnceWith(
      new Date("2026-12-20T02:00:00.000Z"),
    );
  });
});
