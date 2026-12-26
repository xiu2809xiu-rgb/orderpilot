import { describe, expect, it } from "vitest";
import { waitAfterFailures, waitForCompleter } from "./delivery-policy.js";

const minutes = (ms: number) => ms / 60_000;

describe("how long an event waits after a failed run", () => {
  it("doubles from one minute and stops at an hour", () => {
    expect(
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => minutes(waitAfterFailures(n))),
    ).toEqual([1, 2, 4, 8, 16, 32, 60, 60, 60]);
  });

  it("stays an hour however often it failed", () => {
    expect(minutes(waitAfterFailures(5_000))).toBe(60);
  });

  it("stops at five minutes while another system is away, so its events follow soon after it is back", () => {
    expect(
      [1, 2, 3, 4, 5, 5_000].map((n) => minutes(waitForCompleter(n))),
    ).toEqual([1, 2, 4, 5, 5, 5]);
  });
});
