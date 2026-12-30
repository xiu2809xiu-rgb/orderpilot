import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useSettledText } from "./useSettledText";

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

it("gives a text once it has stood for the whole time, and none that was typed over", () => {
  const { result, rerender } = renderHook(
    ({ text }) => useSettledText(text, 500),
    { initialProps: { text: "" } },
  );
  rerender({ text: "u" });
  pass(300);
  rerender({ text: "up" });
  // Half a second after the first letter, and not after the second one.
  pass(300);
  expect(result.current).toBe("");
  pass(200);
  expect(result.current).toBe("up");
});
