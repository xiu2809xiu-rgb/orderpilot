import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSettled } from "./useSettled";

let at = 0;
beforeEach(() => {
  at = 10_000;
  vi.spyOn(performance, "now").mockImplementation(() => at);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const start = (id: string | undefined) =>
  renderHook(
    ({ taskId }: { taskId: string | undefined }) => useSettled(taskId),
    {
      initialProps: { taskId: id },
    },
  );

describe("whether the task in hand has stood in its place for a moment", () => {
  it("is so at once for the first task, also when it came after the page", () => {
    expect(start("a").result.current()).toBe(true);
    const later = start(undefined);
    later.rerender({ taskId: "a" });
    expect(later.result.current()).toBe(true);
  });

  it("is not so for the task that takes another's place, until 600 ms have passed", () => {
    const { result, rerender } = start("a");
    rerender({ taskId: "b" });
    expect(result.current()).toBe(false);
    at += 600;
    expect(result.current()).toBe(false);
    at += 1;
    expect(result.current()).toBe(true);
  });

  it("starts again with each task, and not when the page draws the same one anew", () => {
    const { result, rerender } = start("a");
    rerender({ taskId: "b" });
    at += 700;
    rerender({ taskId: "b" });
    expect(result.current()).toBe(true);
    rerender({ taskId: "c" });
    expect(result.current()).toBe(false);
  });

  it("counts from the moment the last one left when nothing took its place at first", () => {
    const { result, rerender } = start("a");
    rerender({ taskId: undefined });
    at += 500;
    rerender({ taskId: "b" });
    expect(result.current()).toBe(false);
    at += 101;
    expect(result.current()).toBe(true);
  });
});
