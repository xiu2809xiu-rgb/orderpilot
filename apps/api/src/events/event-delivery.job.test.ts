import { Logger } from "@nestjs/common";
import type { HttpAdapterHost } from "@nestjs/core";
import type { Job } from "bullmq";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../config/app-config.js";
import type { RedisService } from "../redis/redis.service.js";
import { EventDeliveryJob } from "./event-delivery.job.js";
import type { EventDeliveryService } from "./event-delivery.service.js";

// No Redis here: these tests are about when the job looks, not about the queue.
vi.mock("bullmq", () => ({
  Worker: class {
    on(): void {
      // Nobody listens in these tests.
    }
    close(): Promise<void> {
      return Promise.resolve();
    }
  },
}));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(
  options: {
    enabled?: boolean;
    server?: unknown;
    deliverDue?: (goOn: () => boolean) => Promise<number>;
  } = {},
) {
  const delivery = {
    deliverDue: vi.fn(options.deliverDue ?? (() => Promise.resolve(0))),
    cleanUp: vi.fn(() => Promise.resolve(0)),
  };
  const job = new EventDeliveryJob(
    {
      events: { deliveryEnabled: options.enabled ?? true },
    } as unknown as AppConfig,
    {
      client: { duplicate: () => ({ on: vi.fn(), disconnect: vi.fn() }) },
    } as unknown as RedisService,
    delivery as unknown as EventDeliveryService,
    { httpAdapter: options.server } as unknown as HttpAdapterHost,
  );
  return { job, delivery };
}

const queued = (name: string) => ({ name, data: {} }) as unknown as Job;

describe("EventDeliveryJob.onApplicationBootstrap", () => {
  it.each([
    [false, {}, 0],
    [true, undefined, 0],
    [true, {}, 1],
  ])(
    "switched on: %s, with the server %o: starts %i times",
    (enabled, server, times) => {
      const { job } = setup({ enabled, server });
      const start = vi.spyOn(job, "start").mockImplementation(() => undefined);
      job.onApplicationBootstrap();
      expect(start).toHaveBeenCalledTimes(times);
    },
  );
});

describe("EventDeliveryJob", () => {
  it("delivers on a job that wakes it, and ignores any other", async () => {
    const { job, delivery } = setup();
    await job.handle(queued("something-else"));
    expect(delivery.deliverDue).not.toHaveBeenCalled();
    await job.handle(queued("deliver"));
    expect(delivery.deliverDue).toHaveBeenCalledTimes(1);
    expect(delivery.cleanUp).not.toHaveBeenCalled();
  });

  it("sweeps once at a time: deliver what is due, then remove the old ones", async () => {
    let finish: (n: number) => void = () => undefined;
    const { job, delivery } = setup({
      deliverDue: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    job.sweepOnce();
    job.sweepOnce();
    expect(delivery.deliverDue).toHaveBeenCalledTimes(1);
    expect(delivery.cleanUp).not.toHaveBeenCalled();
    finish(0);
    await vi.waitFor(() => {
      expect(delivery.cleanUp).toHaveBeenCalledTimes(1);
    });
    await vi.waitFor(() => {
      job.sweepOnce();
      expect(delivery.deliverDue).toHaveBeenCalledTimes(2);
    });
  });

  it("looks at the start and every minute, so a lost wake-up costs a minute, and no more once it is stopped", async () => {
    vi.useFakeTimers();
    const { job, delivery } = setup({ server: {} });
    job.onApplicationBootstrap();
    expect(delivery.deliverDue).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(delivery.deliverDue).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(delivery.deliverDue).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(delivery.deliverDue).toHaveBeenCalledTimes(3);
    await job.stop();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(delivery.deliverDue).toHaveBeenCalledTimes(3);
  });

  it("goes on after a sweep that failed, and logs the class of the error only", async () => {
    const error = vi
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { job, delivery } = setup({
      deliverDue: () => Promise.reject(new TypeError("row PO-IN-4807")),
    });
    job.sweepOnce();
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledTimes(1);
    });
    expect(error.mock.calls[0]?.[0]).toEqual({ errorName: "TypeError" });
    expect(JSON.stringify(error.mock.calls)).not.toContain("PO-IN-4807");
    await vi.waitFor(() => {
      job.sweepOnce();
      expect(delivery.deliverDue).toHaveBeenCalledTimes(2);
    });
  });

  it("tells a run that is under way to end when the API stops", async () => {
    let goOn: (() => boolean) | null = null;
    const { job } = setup({
      deliverDue: (asked) => {
        goOn = asked;
        return Promise.resolve(0);
      },
    });
    await job.handle(queued("deliver"));
    const asked = goOn as (() => boolean) | null;
    expect(asked?.()).toBe(true);
    await job.stop();
    expect(asked?.()).toBe(false);
  });
});
