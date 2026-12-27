import type * as BullMq from "bullmq";
import { UnrecoverableError, type Job } from "bullmq";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { RunningProcess } from "../config/running-process.js";
import {
  connection,
  made,
  redis,
  site,
} from "../../test/support/made-workers.js";
import { QueueConsumer, type ConsumerSettings } from "./queue-consumer.js";

vi.mock("bullmq", async (original) => {
  const { withoutRedis } = await import("../../test/support/made-workers.js");
  return withoutRedis(await original<typeof BullMq>());
});

const settings: ConsumerSettings = { queue: "things", enabled: true };

class Plain extends QueueConsumer {
  readonly handled: Job[] = [];
  readonly failures: [unknown, "job" | "sweep"][] = [];

  constructor(options: Partial<ConsumerSettings> = {}, runsJobs = true) {
    const running = { runsJobs } as unknown as RunningProcess;
    super(running, redis, { ...settings, ...options });
  }
  handle(job: Job): Promise<void> {
    this.handled.push(job);
    return Promise.resolve();
  }
  get isEnding(): boolean {
    return this.stopping;
  }
  read<Data>(job: Job, schema: z.ZodType<Data>): Data {
    return this.dataOf(job, schema);
  }
  protected failed(error: unknown, what: "job" | "sweep"): void {
    this.failures.push([error, what]);
  }
}

class Sweeping extends Plain {
  constructor(readonly look: () => Promise<void>) {
    super();
  }
  protected override sweep(): Promise<void> {
    return this.look();
  }
}

const jobOf = (data: unknown) => ({ name: "one", data }) as unknown as Job;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  made.length = 0;
  site.inUse = true;
});

describe("a consumer starts by itself", () => {
  it.each([
    [true, true, 1],
    [true, false, 0],
    [false, true, 0],
  ])(
    "switched on: %s, in a process that runs the jobs: %s: %i workers",
    (enabled, runsJobs, workers) => {
      new Plain({ enabled }, runsJobs).onApplicationBootstrap();
      expect(made).toHaveLength(workers);
    },
  );

  it("works through its own queue, one job at a time, on a connection of its own", async () => {
    const consumer = new Plain();
    consumer.start();
    expect(made[0]).toMatchObject({
      queue: "things",
      options: { connection, prefix: "orderpilot", concurrency: 1 },
    });
    const job = jobOf({});
    await made[0]?.work(job);
    expect(consumer.handled).toEqual([job]);
  });

  it("works on as many jobs at once as it is told", () => {
    new Plain({ concurrency: 3 }).start();
    expect(made[0]?.options).toMatchObject({ concurrency: 3 });
  });

  it("listens to the errors of a Redis that is away, which would end the process otherwise", () => {
    new Plain().start();
    expect(connection.on).toHaveBeenCalledWith("error", expect.any(Function));
    expect(made[0]?.listeners.has("error")).toBe(true);
  });

  it("is told of a job that failed", () => {
    const consumer = new Plain();
    consumer.start();
    const error = new Error("no");
    made[0]?.listeners.get("failed")?.(jobOf({}), error);
    expect(consumer.failures).toEqual([[error, "job"]]);
  });
});

describe("the sweep of a consumer", () => {
  it("runs at the start and every minute while somebody uses the site, and no more once it is stopped", async () => {
    const look = vi.fn(() => Promise.resolve());
    const consumer = new Sweeping(look);
    consumer.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(look).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(look).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(look).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(look).toHaveBeenCalledTimes(3);
    await consumer.stop();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(look).toHaveBeenCalledTimes(3);
  });

  it("runs at the start and once an hour while nobody uses the site", async () => {
    vi.setSystemTime("2026-12-27T01:17:00Z");
    site.inUse = false;
    const look = vi.fn(() => Promise.resolve());
    new Sweeping(look).start();
    await vi.advanceTimersByTimeAsync(42 * 60_000);
    expect(look).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(look).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(59 * 60_000);
    expect(look).toHaveBeenCalledTimes(2);
  });

  it("does not start again while the last one is still running", async () => {
    const looks = [
      Promise.withResolvers<undefined>(),
      Promise.withResolvers<undefined>(),
    ];
    const look = vi.fn(() => looks[look.mock.calls.length - 1]?.promise);
    const consumer = new Sweeping(look as () => Promise<void>);
    consumer.start();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(look).toHaveBeenCalledTimes(1);
    looks[0]?.resolve(undefined);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(look).toHaveBeenCalledTimes(2);
  });

  it("goes on after one that failed, and says so", async () => {
    const error = new Error("away");
    const look = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(error)
      .mockResolvedValue();
    const consumer = new Sweeping(look);
    consumer.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(consumer.failures).toEqual([[error, "sweep"]]);
    expect(look).toHaveBeenCalledTimes(2);
  });

  it("is not there for a consumer that has none", () => {
    const consumer = new Plain();
    consumer.start();
    consumer.sweepOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a consumer that is stopped", () => {
  /** Stops it, and says whether that is done after `ms`. */
  async function isStoppedAfter(consumer: Plain, ms: number) {
    let done = false;
    void consumer.stop().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(ms);
    return done;
  }

  it("closes its worker, lets go of its connection and tells a run that is under way", async () => {
    const consumer = new Plain();
    consumer.start();
    expect(consumer.isEnding).toBe(false);
    expect(await isStoppedAfter(consumer, 0)).toBe(true);
    expect(made[0]?.close).toHaveBeenCalledTimes(1);
    expect(connection.disconnect).toHaveBeenCalledTimes(1);
    expect(consumer.isEnding).toBe(true);
    consumer.start();
    expect(consumer.isEnding).toBe(false);
  });

  it("is stopped when its process ends", async () => {
    const consumer = new Plain();
    consumer.start();
    await consumer.onModuleDestroy();
    expect(made[0]?.close).toHaveBeenCalledTimes(1);
    expect(connection.disconnect).toHaveBeenCalledTimes(1);
  });

  it("waits for the sweep that is under way", async () => {
    const look = Promise.withResolvers<undefined>();
    const consumer = new Sweeping(() => look.promise);
    consumer.start();
    const stopped = isStoppedAfter(consumer, 1_000);
    expect(await stopped).toBe(false);
    expect(connection.disconnect).not.toHaveBeenCalled();
    look.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(connection.disconnect).toHaveBeenCalledTimes(1);
  });

  it("does not wait longer than five seconds for a Redis that is away", async () => {
    const consumer = new Plain();
    consumer.start();
    const worker = made[0];
    if (worker) worker.close = () => new Promise(() => undefined);
    expect(await isStoppedAfter(consumer, 4_999)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(connection.disconnect).toHaveBeenCalledTimes(1);
  });
});

describe("the data of a job", () => {
  const schema = z.object({ id: z.string() });

  it("is what the schema makes of it", () => {
    expect(new Plain().read(jobOf({ id: "a", more: 1 }), schema)).toEqual({
      id: "a",
    });
  });

  it("ends a job that is not ours, without another try", () => {
    expect(() => new Plain().read(jobOf({ id: 1 }), schema)).toThrow(
      UnrecoverableError,
    );
  });
});
