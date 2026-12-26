import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENQUEUE_LIMIT_MS, takenInTime } from "./enqueue.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("takenInTime", () => {
  it("is true once the queue took the job, and leaves no timer behind", async () => {
    await expect(takenInTime(Promise.resolve({ id: "1" }))).resolves.toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is false after the limit, and not before, when the queue does not answer", async () => {
    let answer: boolean | undefined;
    void takenInTime(new Promise(() => undefined)).then((taken) => {
      answer = taken;
    });
    await vi.advanceTimersByTimeAsync(ENQUEUE_LIMIT_MS - 1);
    expect(answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(answer).toBe(false);
  });

  it("leaves a failure in time to the caller", async () => {
    await expect(
      takenInTime(Promise.reject(new Error("refused"))),
    ).rejects.toThrow("refused");
  });
});
