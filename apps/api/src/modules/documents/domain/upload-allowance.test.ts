import { describe, expect, it } from "vitest";
import { DocumentUploadAllowance } from "./upload-allowance.js";

const allowance = new DocumentUploadAllowance({ perHour: 10, perDay: 50 });
const now = new Date("2026-12-10T04:00:00.000Z");

describe("DocumentUploadAllowance", () => {
  it("lets the tenth upload of an hour in and refuses the eleventh", () => {
    expect(allowance.judge({ lastHour: 9, lastDay: 9 })).toEqual({ ok: true });
    expect(allowance.judge({ lastHour: 10, lastDay: 10 })).toEqual({
      ok: false,
      code: "rate_limited",
      window: "hour",
    });
  });

  it("refuses the fifty-first of a day even when the hour is quiet", () => {
    expect(allowance.judge({ lastHour: 2, lastDay: 49 })).toEqual({ ok: true });
    expect(allowance.judge({ lastHour: 2, lastDay: 50 })).toEqual({
      ok: false,
      code: "rate_limited",
      window: "day",
    });
  });

  it("starts each window exactly one hour and one day back", () => {
    expect(allowance.hourStart(now).toISOString()).toBe(
      "2026-12-10T03:00:00.000Z",
    );
    expect(allowance.dayStart(now).toISOString()).toBe(
      "2026-12-09T04:00:00.000Z",
    );
  });

  it("says how long until the oldest counted upload leaves the window, never less than a second", () => {
    const oldest = new Date("2026-12-10T03:20:00.000Z");
    expect(allowance.retryAfterSeconds("hour", oldest, now)).toBe(20 * 60);
    expect(
      allowance.retryAfterSeconds(
        "hour",
        new Date("2026-12-10T03:00:00Z"),
        now,
      ),
    ).toBe(1);
  });
});
