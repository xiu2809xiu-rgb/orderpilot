import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useFirstWait } from "./useFirstWait";

/** What it answers to each of these in turn. */
function through(...loading: boolean[]) {
  const { result, rerender } = renderHook((now: boolean) => useFirstWait(now), {
    initialProps: loading[0] ?? false,
  });
  return loading.map((now) => {
    rerender(now);
    return result.current;
  });
}

describe("useFirstWait", () => {
  it("waits from a start that loads until it has loaded", () => {
    expect(through(true, true, false)).toEqual([true, true, false]);
  });

  it("never waits again after that, though something loads", () => {
    expect(through(true, false, true, true)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it("does not wait for what was there from the start", () => {
    expect(through(false, true)).toEqual([false, false]);
  });
});
