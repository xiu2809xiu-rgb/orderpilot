import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWordStream } from "./useWordStream";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const TEXT = "one two three four five";

function motion(reduced: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduced && query.includes("reduce"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

describe("the words of an answer being written in", () => {
  it("reveals two words at a time, then says it is done once", () => {
    motion(false);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const done = vi.fn();
    const { result } = renderHook(() => useWordStream(TEXT, true, false, done));
    expect(result.current).toBe("");
    act(() => {
      vi.advanceTimersByTime(38);
    });
    expect(result.current).toBe("one two");
    act(() => {
      vi.advanceTimersByTime(38 * 2);
    });
    expect(result.current).toBe(TEXT);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("shows the whole text at once under reduced motion", () => {
    motion(true);
    const done = vi.fn();
    const { result } = renderHook(() => useWordStream(TEXT, true, false, done));
    expect(result.current).toBe(TEXT);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("shows the whole text of a turn that is settled, without writing it in", () => {
    motion(false);
    const done = vi.fn();
    const { result } = renderHook(() => useWordStream(TEXT, false, true, done));
    expect(result.current).toBe(TEXT);
    expect(done).not.toHaveBeenCalled();
  });
});
