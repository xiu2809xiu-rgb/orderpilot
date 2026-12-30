import { Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../config/app-config.js";
import type { RunningProcess } from "../config/running-process.js";
import type { RedisService } from "../redis/redis.service.js";
import { EventDeliveryJob } from "./event-delivery.job.js";
import type { EventDeliveryService } from "./event-delivery.service.js";

afterEach(() => {
  vi.restoreAllMocks();
});

function setup(
  options: {
    enabled?: boolean;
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
    { runsJobs: true } as unknown as RunningProcess,
    {} as unknown as RedisService,
    delivery as unknown as EventDeliveryService,
  );
  return { job, delivery };
}

const queued = (name: string) => ({ name, data: {} }) as unknown as Job;

describe("EventDeliveryJob", () => {
  it.each([
    [true, 1],
    [false, 0],
  ])("switched on: %s: starts %i times", (enabled, times) => {
    const { job } = setup({ enabled });
    const start = vi.spyOn(job, "start").mockImplementation(() => undefined);
    job.onApplicationBootstrap();
    expect(start).toHaveBeenCalledTimes(times);
  });

  it("delivers on a job that wakes it, and ignores any other", async () => {
    const { job, delivery } = setup();
    await job.handle(queued("something-else"));
    expect(delivery.deliverDue).not.toHaveBeenCalled();
    await job.handle(queued("deliver"));
    expect(delivery.deliverDue).toHaveBeenCalledTimes(1);
    expect(delivery.cleanUp).not.toHaveBeenCalled();
  });

  it("sweeps: first it delivers what is due, then it removes the old ones", async () => {
    const due = Promise.withResolvers<number>();
    const { job, delivery } = setup({ deliverDue: () => due.promise });
    job.sweepOnce();
    await vi.waitFor(() => {
      expect(delivery.deliverDue).toHaveBeenCalledTimes(1);
    });
    expect(delivery.cleanUp).not.toHaveBeenCalled();
    due.resolve(0);
    await vi.waitFor(() => {
      expect(delivery.cleanUp).toHaveBeenCalledTimes(1);
    });
  });

  it("logs the class of an error only", async () => {
    const error = vi
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const { job } = setup({
      deliverDue: () => Promise.reject(new TypeError("row PO-IN-4807")),
    });
    job.sweepOnce();
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledTimes(1);
    });
    expect(error.mock.calls[0]?.[0]).toEqual({ errorName: "TypeError" });
    expect(JSON.stringify(error.mock.calls)).not.toContain("PO-IN-4807");
  });

  it("tells a run that is under way to end when the process stops", async () => {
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
