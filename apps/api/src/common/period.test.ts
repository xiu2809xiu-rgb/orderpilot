import { expect, it } from "vitest";
import { isWithin, singaporeMonth } from "./period.js";

it("begins and ends a month at midnight in Singapore", () => {
  expect(singaporeMonth("2026-12")).toEqual({
    from: new Date("2026-11-30T16:00:00Z"),
    to: new Date("2026-12-31T16:00:00Z"),
  });
  expect(singaporeMonth("2027-01").from).toEqual(singaporeMonth("2026-12").to);
  expect(singaporeMonth("2028-02").to).toEqual(
    new Date("2028-02-29T16:00:00Z"),
  );
});

it("counts its first moment and not the first of the next one", () => {
  const month = singaporeMonth("2026-12");
  expect(isWithin(month, month.from)).toBe(true);
  expect(isWithin(month, new Date(month.from.getTime() - 1))).toBe(false);
  expect(isWithin(month, new Date(month.to.getTime() - 1))).toBe(true);
  expect(isWithin(month, month.to)).toBe(false);
});
