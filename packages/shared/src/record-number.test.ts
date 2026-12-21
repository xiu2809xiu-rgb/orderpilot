import { describe, expect, it } from "vitest";
import { singaporeDayStart } from "./record-number.js";

describe("singaporeDayStart", () => {
  it("returns Singapore midnight for 15:59 UTC (23:59 Singapore)", () => {
    expect(
      singaporeDayStart(new Date("2026-12-16T15:59:59.999Z")).toISOString(),
    ).toBe("2026-12-15T16:00:00.000Z");
  });

  it("rolls over at 16:00 UTC", () => {
    expect(
      singaporeDayStart(new Date("2026-12-16T16:00:00.000Z")).toISOString(),
    ).toBe("2026-12-16T16:00:00.000Z");
  });

  it("is stable across the UTC midnight", () => {
    const before = singaporeDayStart(new Date("2026-12-16T23:59:00.000Z"));
    const after = singaporeDayStart(new Date("2026-12-17T00:01:00.000Z"));
    expect(before.toISOString()).toBe("2026-12-16T16:00:00.000Z");
    expect(after.getTime()).toBe(before.getTime());
  });
});
