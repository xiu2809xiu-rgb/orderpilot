import { EventEmitter } from "node:events";
import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Database, WrittenListener } from "../database/database.js";
import type { TableName } from "../database/prisma.service.js";
import type { RedisService } from "../redis/redis.service.js";
import { HEAR_WITHIN_MS, LiveChannel } from "./live-channel.js";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A Redis connection a test opens, closes and speaks through. */
class FakeRedis extends EventEmitter {
  status = "ready";
  readonly copies: FakeRedis[] = [];
  readonly copyOptions: unknown[] = [];
  readonly publish = vi.fn(() => Promise.resolve(1));
  readonly subscribe = vi.fn<(channel: string) => Promise<number>>(() =>
    Promise.resolve(1),
  );
  readonly disconnect = vi.fn();

  constructor(readonly options: { db?: number } = { db: 3 }) {
    super();
  }

  duplicate(options: unknown): FakeRedis {
    const copy = new FakeRedis(this.options);
    this.copies.push(copy);
    this.copyOptions.push(options);
    return copy;
  }
}

function setup(redis = new FakeRedis()) {
  const written: WrittenListener[] = [];
  const database = {
    onWritten: (listener: WrittenListener) => written.push(listener),
  };
  const channel = new LiveChannel(
    database as unknown as Database,
    { client: redis } as unknown as RedisService,
  );
  channel.onModuleInit();
  /** A change to these tables has just been stored by this process. */
  const stored = (...tables: TableName[]) => {
    for (const listener of written) listener(new Set(tables));
  };
  const heard: string[][] = [];
  const lost = vi.fn();
  channel.onChange({
    written: (tables) => heard.push([...tables]),
    lost,
  });
  return { redis, channel, stored, heard, lost };
}

/** Opens the listening connection and lets Redis take the subscription. */
async function listening(setUp: ReturnType<typeof setup>): Promise<FakeRedis> {
  const hears = setUp.channel.hearsOthers();
  const subscriber = setUp.redis.copies[0];
  if (subscriber === undefined) throw new Error("no second connection");
  subscriber.emit("ready");
  expect(await hears).toBe(true);
  return subscriber;
}

describe("LiveChannel, telling the others", () => {
  it("sends the names of the tables that concern a page, and of no other", () => {
    const { redis, stored } = setup();
    stored("SalesOrder", "AuditEvent", "SalesOrderLine");
    expect(redis.publish.mock.calls).toEqual([
      ["orderpilot:live:3", "SalesOrder,SalesOrderLine"],
    ]);
  });

  it("sends nothing for a change no page shows", () => {
    const { redis, stored } = setup();
    stored("AuditEvent", "ClickstreamEvent");
    expect(redis.publish).not.toHaveBeenCalled();
  });

  it("names its channel after the database number, which Redis itself does not keep apart", () => {
    const { redis, stored } = setup(new FakeRedis({}));
    stored("Draft");
    expect(redis.publish.mock.calls).toEqual([["orderpilot:live:0", "Draft"]]);
  });

  it("keeps the names while Redis is away and sends each once when it is back", () => {
    const { redis, stored } = setup();
    redis.status = "reconnecting";
    stored("Draft");
    stored("Document", "Draft");
    expect(redis.publish).not.toHaveBeenCalled();
    redis.status = "ready";
    redis.emit("ready");
    expect(redis.publish.mock.calls).toEqual([
      ["orderpilot:live:3", "Draft,Document"],
    ]);
    redis.emit("ready");
    expect(redis.publish).toHaveBeenCalledOnce();
  });

  it("logs a message that could not be sent by the kind of the error only", async () => {
    const warn = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
    const { redis, stored } = setup();
    redis.publish.mockRejectedValueOnce(new TypeError("redis://secret@host"));
    stored("Draft");
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledOnce();
    });
    expect(JSON.stringify(warn.mock.calls)).toContain("TypeError");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
  });
});

describe("LiveChannel, hearing the others", () => {
  it("opens no second connection until a page asks, and then one for all pages", async () => {
    const setUp = setup();
    expect(setUp.redis.copies).toHaveLength(0);
    const subscriber = await listening(setUp);
    expect(await setUp.channel.hearsOthers()).toBe(true);
    expect(setUp.redis.copies).toHaveLength(1);
    expect(subscriber.subscribe.mock.calls).toEqual([["orderpilot:live:3"]]);
    // Otherwise the client subscribes again on its own, and nobody here knows when.
    expect(setUp.redis.copyOptions).toEqual([{ autoResubscribe: false }]);
  });

  it("passes on the tables of a message, without a name this version does not know", async () => {
    const setUp = setup();
    const subscriber = await listening(setUp);
    subscriber.emit(
      "message",
      "orderpilot:live:3",
      "SalesOrder,Invoice,constructor,Draft",
    );
    expect(setUp.heard).toEqual([["SalesOrder", "Draft"]]);
  });

  it("answers no when Redis does not take the subscription in time", async () => {
    vi.useFakeTimers();
    const { channel } = setup();
    const hears = channel.hearsOthers();
    await vi.advanceTimersByTimeAsync(HEAR_WITHIN_MS);
    expect(await hears).toBe(false);
  });

  it("answers a page that waits as soon as it hears, also when the first try to connect failed", async () => {
    const { redis, channel, lost } = setup();
    const hears = channel.hearsOthers();
    const [subscriber] = redis.copies;
    // As Redis starts: refused, closed, and there at the next try.
    expect(() => subscriber?.emit("error", new Error("refused"))).not.toThrow();
    subscriber?.emit("close");
    subscriber?.emit("ready");
    expect(await hears).toBe(true);
    // It had not heard anything yet, so nobody has lost it.
    expect(lost).not.toHaveBeenCalled();
  });

  it("says that it hears nothing when the connection closes, and hears again after the next subscription", async () => {
    vi.useFakeTimers();
    const setUp = setup();
    const subscriber = await listening(setUp);
    subscriber.emit("close");
    expect(setUp.lost).toHaveBeenCalledOnce();
    // Tries that fail are the same silence, not a new one.
    subscriber.emit("close");
    expect(setUp.lost).toHaveBeenCalledOnce();

    const away = setUp.channel.hearsOthers();
    await vi.advanceTimersByTimeAsync(HEAR_WITHIN_MS);
    expect(await away).toBe(false);

    const back = setUp.channel.hearsOthers();
    subscriber.emit("ready");
    expect(await back).toBe(true);
    expect(subscriber.subscribe).toHaveBeenCalledTimes(2);
  });

  it("does not take a subscription that failed for hearing", async () => {
    vi.useFakeTimers();
    const setUp = setup();
    const hears = setUp.channel.hearsOthers();
    const subscriber = setUp.redis.copies[0];
    subscriber?.subscribe.mockRejectedValueOnce(new Error("closed"));
    subscriber?.emit("ready");
    await vi.advanceTimersByTimeAsync(HEAR_WITHIN_MS);
    expect(await hears).toBe(false);
  });

  it("closes the second connection with the app", async () => {
    const setUp = setup();
    const subscriber = await listening(setUp);
    setUp.channel.onModuleDestroy();
    expect(subscriber.disconnect).toHaveBeenCalledOnce();
  });
});
