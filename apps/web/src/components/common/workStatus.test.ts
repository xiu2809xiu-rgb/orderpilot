import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sayWorking, useWorkStatus } from "./workStatus";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const slow = () => useWorkStatus.getState().slow;

describe("work that takes a while", () => {
  it("is said after half a second, until it ends", () => {
    const end = sayWorking();
    vi.advanceTimersByTime(499);
    expect(slow()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(slow()).toBe(1);
    end();
    expect(slow()).toBe(0);
  });

  it("is not said when it ends sooner", () => {
    const end = sayWorking();
    vi.advanceTimersByTime(300);
    end();
    vi.advanceTimersByTime(1_000);
    expect(slow()).toBe(0);
  });

  it("is said until the last of several has ended", () => {
    const first = sayWorking();
    const second = sayWorking();
    vi.advanceTimersByTime(500);
    expect(slow()).toBe(2);
    first();
    expect(slow()).toBe(1);
    second();
    expect(slow()).toBe(0);
  });
});
