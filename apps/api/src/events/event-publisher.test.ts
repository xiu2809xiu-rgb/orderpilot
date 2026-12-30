import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  confirmedData,
  DOCUMENT_ID,
  EVENT_NOW,
  MovableClock,
  PERSON_ID,
  reopenedData,
} from "../../test/support/events.js";
import type { AfterCommit, Database } from "../database/database.js";
import { EventPublisher } from "./event-publisher.js";
import type { EventWakeUp } from "./event-wake-up.js";
import type { OutboxRepository } from "./outbox.repository.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const subject = { type: "document", id: DOCUMENT_ID };
const happened = new Date("2026-12-27T01:59:58.000Z");
const about = {
  subject,
  occurredAt: happened,
  actorUserId: PERSON_ID,
  traceId: "trace-1",
};
const reopened = {
  ...about,
  name: "document.reopened",
  revision: 4,
  data: reopenedData(),
} as const;

function setup(options: { open?: boolean; stored?: boolean } = {}) {
  const hooks: AfterCommit[] = [];
  const database = {
    inTransaction: options.open ?? true,
    afterCommit: vi.fn((work: AfterCommit) => {
      hooks.push(work);
      return Promise.resolve();
    }),
  };
  const outbox = {
    add: vi.fn(() => Promise.resolve(options.stored ?? true)),
    forget: vi.fn(() => Promise.resolve(1)),
    hold: vi.fn(() => Promise.resolve()),
  };
  const wakeUp = { send: vi.fn(() => Promise.resolve()) };
  const publisher = new EventPublisher(
    database as unknown as Database,
    outbox as unknown as OutboxRepository,
    wakeUp as unknown as EventWakeUp,
    new MovableClock(),
  );
  const commit = async () => {
    for (const hook of hooks) await hook();
  };
  return { publisher, outbox, wakeUp, commit };
}

describe("EventPublisher.publish", () => {
  it("stores the event, due at once, and wakes the delivery only after the commit", async () => {
    const t = setup();
    await t.publisher.publish(reopened);
    expect(t.outbox.add).toHaveBeenCalledWith({
      name: "document.reopened",
      idempotencyKey: `document.reopened:${DOCUMENT_ID}:4`,
      subject,
      actorUserId: PERSON_ID,
      traceId: "trace-1",
      occurredAt: happened,
      data: reopenedData(),
      completedAt: EVENT_NOW,
      dueAt: EVENT_NOW,
    });
    expect(t.wakeUp.send).not.toHaveBeenCalled();
    await t.commit();
    expect(t.wakeUp.send).toHaveBeenCalledTimes(1);
    expect(t.wakeUp.send).toHaveBeenCalledWith("trace-1");
  });

  it("marks document.confirmed as not complete: its items are still to be found", async () => {
    const t = setup();
    await t.publisher.publish({
      ...about,
      name: "document.confirmed",
      revision: 4,
      data: confirmedData(),
    });
    expect(t.outbox.add).toHaveBeenCalledWith(
      expect.objectContaining({ data: confirmedData(), completedAt: null }),
    );
  });

  it("refuses outside a transaction: the event could be stored without its change", async () => {
    const t = setup({ open: false });
    await expect(t.publisher.publish(reopened)).rejects.toThrow(RangeError);
    await expect(
      t.publisher.forget("document.confirmed", subject),
    ).rejects.toThrow(RangeError);
    await expect(
      t.publisher.waitForHandlers("document.confirmed", subject),
    ).rejects.toThrow(RangeError);
    expect(t.outbox.add).not.toHaveBeenCalled();
    expect(t.outbox.forget).not.toHaveBeenCalled();
    expect(t.outbox.hold).not.toHaveBeenCalled();
  });

  it("throws on data its own schema refuses, so that the change rolls back with it", async () => {
    const t = setup();
    await expect(
      t.publisher.publish({
        ...reopened,
        data: reopenedData({ reopenedById: "someone" }),
      }),
    ).rejects.toThrow();
    expect(t.outbox.add).not.toHaveBeenCalled();
  });

  it("wakes nobody for an event that is stored already, and says so without its data", async () => {
    const warn = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
    const t = setup({ stored: false });
    await t.publisher.publish({
      ...reopened,
      data: reopenedData({ orderNo: "SO-20261227-0009" }),
    });
    await t.commit();
    expect(t.wakeUp.send).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ traceId: "trace-1" });
    expect(JSON.stringify(warn.mock.calls)).not.toContain("SO-20261227-0009");
  });
});

describe("erasing a record with events", () => {
  it("holds, then removes, the events of one name about one record", async () => {
    const t = setup();
    await t.publisher.waitForHandlers("document.confirmed", subject);
    expect(t.outbox.hold).toHaveBeenCalledWith("document.confirmed", subject);
    expect(t.outbox.forget).not.toHaveBeenCalled();
    await t.publisher.forget("document.confirmed", subject);
    expect(t.outbox.forget).toHaveBeenCalledWith("document.confirmed", subject);
  });
});
