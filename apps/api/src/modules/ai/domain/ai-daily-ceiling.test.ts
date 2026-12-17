import { describe, expect, it } from "vitest";
import { AiDailyCeiling, parseMicros } from "./ai-daily-ceiling.js";

const ceiling = new AiDailyCeiling(10, "5.00");

describe("the daily ceiling", () => {
  it("allows usage below both limits", () => {
    expect(ceiling.check({ calls: 9, costUsd: "4.9999" })).toEqual({
      ok: true,
    });
  });

  it("refuses at exactly the call limit", () => {
    expect(ceiling.check({ calls: 10, costUsd: "0.0000" })).toEqual({
      ok: false,
      limit: "calls",
      used: "10",
      max: "10",
    });
  });

  it("refuses at exactly the cost limit", () => {
    expect(ceiling.check({ calls: 1, costUsd: "5.0000" })).toEqual({
      ok: false,
      limit: "cost",
      used: "5.0000",
      max: "5.00",
    });
  });

  it("refuses everything when the call limit is 0", () => {
    expect(
      new AiDailyCeiling(0, "5.00").check({ calls: 0, costUsd: "0.0000" }),
    ).toMatchObject({ ok: false, limit: "calls" });
  });

  it("checks calls before cost", () => {
    expect(ceiling.check({ calls: 10, costUsd: "9.0000" })).toMatchObject({
      limit: "calls",
    });
  });

  it("compares cost in millionths of a dollar without float error", () => {
    expect(parseMicros("0.1")).toBe(100_000n);
    expect(parseMicros("4.9999")).toBe(4_999_900n);
    expect(
      new AiDailyCeiling(10, "0.30").check({ calls: 0, costUsd: "0.2999" }),
    ).toEqual({ ok: true });
  });

  it("treats an unparsable cost as over the limit", () => {
    expect(ceiling.check({ calls: 0, costUsd: "NaN" })).toMatchObject({
      ok: false,
      limit: "cost",
    });
    expect(ceiling.check({ calls: 0, costUsd: "-1.0000" })).toMatchObject({
      ok: false,
    });
  });

  it("refuses to be built with a limit that is not a count and dollars", () => {
    expect(() => new AiDailyCeiling(-1, "5.00")).toThrow(RangeError);
    expect(() => new AiDailyCeiling(1, "five")).toThrow(RangeError);
  });

  it("starts the day at midnight Singapore time", () => {
    expect(
      AiDailyCeiling.dayStart(Date.parse("2026-12-17T03:00:00Z")).toISOString(),
    ).toBe("2026-12-16T16:00:00.000Z");
  });
});
