import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../config/app-config.js";
import { ENQUEUE_LIMIT_MS } from "../queue/enqueue.js";
import type { QueueService } from "../queue/queue.service.js";
import { EventWakeUp } from "./event-wake-up.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(
  add: () => Promise<unknown> = () => Promise.resolve({ id: "1" }),
  deliveryEnabled = true,
) {
  const added = vi.fn(add);
  const queue = vi.fn(() => ({ add: added }));
  const wakeUp = new EventWakeUp(
    { queue } as unknown as QueueService,
    { events: { deliveryEnabled } } as unknown as AppConfig,
  );
  const error = vi
    .spyOn(Logger.prototype, "error")
    .mockImplementation(() => undefined);
  return { wakeUp, added, queue, error };
}

describe("EventWakeUp.send", () => {
  it("adds one job with no id of its own, tried once and kept by nobody", async () => {
    const t = setup();
    await t.wakeUp.send("trace-1");
    expect(t.queue).toHaveBeenCalledWith("events");
    expect(t.added).toHaveBeenCalledTimes(1);
    expect(t.added).toHaveBeenCalledWith(
      "deliver",
      { traceId: "trace-1" },
      { attempts: 1, removeOnComplete: true, removeOnFail: true },
    );
    expect(t.error).not.toHaveBeenCalled();
  });

  it("adds nothing while the delivery is switched off: no one would take the job", async () => {
    const t = setup(undefined, false);
    await t.wakeUp.send("trace-1");
    expect(t.queue).not.toHaveBeenCalled();
  });

  it("answers after the limit when Redis is away, so the person who pressed does not wait for it", async () => {
    const t = setup(() => new Promise(() => undefined));
    let done = false;
    void t.wakeUp.send("trace-1").then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(ENQUEUE_LIMIT_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(t.error).toHaveBeenCalledTimes(1);
  });

  it("logs a failure by its class and never throws: the sweep delivers the event", async () => {
    const t = setup(() => Promise.reject(new TypeError("redis://user:pw@x")));
    await expect(t.wakeUp.send("trace-1")).resolves.toBeUndefined();
    expect(t.error.mock.calls[0]?.[0]).toEqual({
      traceId: "trace-1",
      errorName: "TypeError",
    });
    expect(JSON.stringify(t.error.mock.calls)).not.toContain("redis://");
  });
});
