import { describe, expect, it } from "vitest";
import {
  monthsOfCoverOf,
  runRateOf,
  stockCoverSchema,
  stockCoverSummarySchema,
} from "./stock-cover.js";

describe("the run rate", () => {
  it.each([
    ["30", "10.0"],
    ["317", "105.7"],
    ["1", "0.3"],
    ["0", "0.0"],
    ["4.5", "1.5"],
  ])("makes %s in three months %s a month", (sold3m, expected) => {
    expect(runRateOf(sold3m)).toBe(expected);
  });
});

describe("the months that stock lasts", () => {
  it.each([
    ["12", "30", "1.2"],
    // The exact pace counts, not the run rate as it is written: 10 over 0.3 is 33.3.
    ["10", "1", "30.0"],
    ["0", "30", "0.0"],
    ["12.5", "30", "1.3"],
    ["900", "1", "2700.0"],
  ])("makes %s on hand with %s sold %s", (onHand, sold3m, expected) => {
    expect(monthsOfCoverOf(onHand, sold3m)).toBe(expected);
  });

  it("rounds a half up, also where the quotient has no exact binary form", () => {
    // 7 over 20 a month is 0.35, which toFixed alone writes as 0.3.
    expect((0.35).toFixed(1)).toBe("0.3");
    expect(monthsOfCoverOf("7", "60")).toBe("0.4");
  });

  it.each(["0", "-3"])("has no answer when %s was sold", (sold3m) => {
    expect(() => monthsOfCoverOf("12", sold3m)).toThrow(RangeError);
  });
});

describe("the contract", () => {
  const facts = {
    state: "new",
    monthsOfCover: null,
    sold3m: "38",
    runRate3m: "12.7",
    runsOutOn: null,
    firstSoldIn: "2026-11",
  };

  it("takes an item without a figure", () => {
    expect(stockCoverSchema.parse(facts)).toEqual(facts);
  });

  it.each([
    ["a state of its own making", { state: "low" }],
    ["a day that is none", { runsOutOn: "2027-02-30" }],
    ["a day for a month", { firstSoldIn: "2026-11-01" }],
    ["a figure that is no number", { monthsOfCover: "a month" }],
  ])("refuses %s", (_, wrong) => {
    expect(stockCoverSchema.safeParse({ ...facts, ...wrong }).success).toBe(
      false,
    );
  });

  it("keeps a row of the list to the state and the months", () => {
    expect(stockCoverSummarySchema.parse(facts)).toEqual({
      state: "new",
      monthsOfCover: null,
    });
  });
});
