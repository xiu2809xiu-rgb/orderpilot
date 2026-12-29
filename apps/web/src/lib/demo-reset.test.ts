import { describe, expect, it } from "vitest";
import { ApiError, NetworkError } from "./api/errors";
import { isDemoReset, startsFreshNightly } from "./demo-reset";

describe("isDemoReset", () => {
  it("is only what the server says with its own code", () => {
    expect(isDemoReset(new ApiError("DEMO_RESET", "m", 401, "t"))).toBe(true);
    expect(isDemoReset(new ApiError("SESSION_EXPIRED", "m", 401, "t"))).toBe(
      false,
    );
    expect(isDemoReset(new NetworkError("DEMO_RESET", "t"))).toBe(false);
    expect(isDemoReset({ code: "DEMO_RESET" })).toBe(false);
    expect(isDemoReset(undefined)).toBe(false);
  });
});

describe("startsFreshNightly", () => {
  const LAST = "2026-12-29T19:31:00.000Z";
  const after = (hours: number) => Date.parse(LAST) + hours * 60 * 60_000;

  it("holds from the reset on, through the next night, and then no longer", () => {
    expect(startsFreshNightly(LAST, after(0))).toBe(true);
    expect(startsFreshNightly(LAST, after(24.5))).toBe(true);
    expect(startsFreshNightly(LAST, after(36) - 1)).toBe(true);
    expect(startsFreshNightly(LAST, after(36))).toBe(false);
  });

  it("holds on a computer whose clock is slow", () => {
    expect(startsFreshNightly(LAST, after(-2))).toBe(true);
  });

  it("does not hold for a demo that was never reset", () => {
    expect(startsFreshNightly(undefined)).toBe(false);
  });
});
