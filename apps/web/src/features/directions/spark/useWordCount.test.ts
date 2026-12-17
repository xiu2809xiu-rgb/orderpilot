import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWordCount } from "./useWordCount";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const TOTAL = 5;

function motion(reduced: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduced && query.includes("reduce"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

describe("the count of words of an answer being written in", () => {
  it("reveals two words at a time, then says it is done once", () => {
    motion(false);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const done = vi.fn();
    const { result } = renderHook(() => useWordCount(TOTAL, true, false, done));
    expect(result.current).toBe(0);
    act(() => {
      vi.advanceTimersByTime(38);
    });
    expect(result.current).toBe(2);
    act(() => {
      vi.advanceTimersByTime(38 * 2);
    });
    expect(result.current).toBe(TOTAL);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("shows the whole count at once under reduced motion", () => {
    motion(true);
    const done = vi.fn();
    const { result } = renderHook(() => useWordCount(TOTAL, true, false, done));
    expect(result.current).toBe(TOTAL);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("shows the whole count of a turn that is settled, without writing it in", () => {
    motion(false);
    const done = vi.fn();
    const { result } = renderHook(() => useWordCount(TOTAL, false, true, done));
    expect(result.current).toBe(TOTAL);
    expect(done).not.toHaveBeenCalled();
  });
});
