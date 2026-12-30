import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLongerThan } from "./useLongerThan";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const pass = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

describe("useLongerThan", () => {
  it("is true only once the time has passed", () => {
    const { result } = renderHook(() => useLongerThan(true, 400));
    expect(result.current).toBe(false);
    pass(399);
    expect(result.current).toBe(false);
    pass(1);
    expect(result.current).toBe(true);
  });

  it("is never true for something that ends sooner", () => {
    const { result, rerender } = renderHook(
      ({ on }) => useLongerThan(on, 400),
      { initialProps: { on: true } },
    );
    pass(300);
    rerender({ on: false });
    pass(1_000);
    expect(result.current).toBe(false);
  });

  it("counts from the beginning when it begins again before the first time is over", () => {
    const { result, rerender } = renderHook(
      ({ on }) => useLongerThan(on, 400),
      { initialProps: { on: true } },
    );
    pass(300);
    rerender({ on: false });
    rerender({ on: true });
    pass(399);
    expect(result.current).toBe(false);
    pass(1);
    expect(result.current).toBe(true);
  });

  it("is false in the same drawing in which it ends, and counts from the beginning the next time", () => {
    const { result, rerender } = renderHook(
      ({ on }) => useLongerThan(on, 400),
      { initialProps: { on: true } },
    );
    pass(400);
    expect(result.current).toBe(true);
    rerender({ on: false });
    expect(result.current).toBe(false);
    rerender({ on: true });
    expect(result.current).toBe(false);
    pass(399);
    expect(result.current).toBe(false);
    pass(1);
    expect(result.current).toBe(true);
  });
});
