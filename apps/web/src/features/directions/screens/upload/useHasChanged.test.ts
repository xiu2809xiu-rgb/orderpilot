import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useHasChanged } from "./useHasChanged";

function startWith(first: string | null) {
  const { result, rerender } = renderHook(
    (words: string | null) => useHasChanged(words),
    { initialProps: first },
  );
  return (words: string | null) => {
    rerender(words);
    return result.current;
  };
}

describe("whether words have changed since they were first there", () => {
  it("is no for the first ones, whether they stand there at once or come late", () => {
    expect(startWith("3 left")("3 left")).toBe(false);
    expect(startWith(null)("3 left")).toBe(false);
  });

  it("is yes from the first others on, also when the first ones are back", () => {
    const now = startWith("3 left");
    expect(now("2 left")).toBe(true);
    expect(now("3 left")).toBe(true);
  });

  it("is no for the same ones after a while without any, and yes for others", () => {
    const now = startWith("3 left");
    expect(now(null)).toBe(false);
    expect(now("3 left")).toBe(false);
    expect(now(null)).toBe(false);
    expect(now("2 left")).toBe(true);
  });
});
