import { describe, expect, it } from "vitest";
import { leftOver, reportLines } from "./demo-reset-report.js";
import type { DemoResetResult } from "./demo-reset.service.js";

const clean: DemoResetResult = {
  removed: { orders: 3, documents: 1, auditEvents: 120 },
  filesDeleted: 2,
  filesLeft: 0,
  redisEmptied: true,
};
const lines = (result: DemoResetResult) =>
  reportLines(result, "db-2026-12-29.dump").join("\n");

describe("what the demo reset prints (#731)", () => {
  it("says what is gone and where it still is", () => {
    expect(lines(clean)).toBe(
      "The demo is back at its sample data.\n" +
        "Gone: 3 orders, 1 document, 2 stored files and 120 audit events.\n" +
        "How it was before is in db-2026-12-29.dump.",
    );
    expect(leftOver(clean)).toBe(false);
  });

  it("names a file that stayed", () => {
    const result = { ...clean, filesLeft: 1 };
    expect(lines(result)).toContain("LEFT OVER: 1 file in the document store");
    expect(leftOver(result)).toBe(true);
  });

  it("names a Redis that did not answer", () => {
    const result = { ...clean, redisEmptied: false };
    expect(lines(result)).toContain("LEFT OVER: Redis did not answer");
    expect(leftOver(result)).toBe(true);
  });
});
