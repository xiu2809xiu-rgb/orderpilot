import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useElapsedSeconds } from "./useElapsedSeconds";

afterEach(() => {
  vi.useRealTimers();
});

describe("the seconds a question has waited", () => {
  it("counts up once a second while active, and stops when it is not", () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "performance"],
    });
    const started = performance.now();
    const { result, rerender } = renderHook(
      ({ active }) => useElapsedSeconds(active, started),
      { initialProps: { active: true } },
    );
    expect(result.current).toBe(0);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current).toBe(3);
    rerender({ active: false });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(result.current).toBe(3);
  });
});
