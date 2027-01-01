import { stockCoverSchema, stockCoverSummarySchema } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { MasterDataItemSales } from "./master-data-reader.js";
import { StockCover, lastFullMonths } from "./stock-cover.js";

const TODAY = "2027-01-01";

/** An item that has sold for years: 30 in the three months before TODAY. */
const sales = (
  patch: Partial<MasterDataItemSales> = {},
): MasterDataItemSales => ({
  itemNo: "I-1",
  units: ["8", "12", "10"],
  firstSoldIn: "2025-01",
  ...patch,
});

const cover = (
  onHand: string,
  sold: MasterDataItemSales | null = sales(),
  today = TODAY,
) => new StockCover(onHand, sold, today);

const NO_FIGURE = { monthsOfCover: null, runsOutOn: null };

describe("the last three full months", () => {
  it.each([
    ["2027-01-01", ["2026-10", "2026-11", "2026-12"]],
    ["2026-12-31", ["2026-09", "2026-10", "2026-11"]],
    ["2027-03-31", ["2026-12", "2027-01", "2027-02"]],
  ])("leaves out the month that runs on %s", (today, months) => {
    expect(lastFullMonths(today)).toEqual(months);
  });
});

describe("how long the stock lasts", () => {
  it("is the stock on hand at the pace of the last three full months", () => {
    const facts = cover("12").facts();
    expect(facts).toEqual({
      state: "lasts",
      monthsOfCover: "1.2",
      sold3m: "30.00",
      runRate3m: "10.0",
      // 12 of 30 in 92 days: 36 days and a bit.
      runsOutOn: "2027-02-06",
      firstSoldIn: null,
    });
    expect(stockCoverSchema.parse(facts)).toEqual(facts);
  });

  it("counts the real days of those three months", () => {
    // The same 30 in the 90 days of December, January and February: 36 days.
    expect(cover("12", sales(), "2027-03-10").facts().runsOutOn).toBe(
      "2027-04-14",
    );
  });

  it.each([
    ["10", "2027-01-01"],
    ["11", "2027-01-02"],
    ["20", "2027-01-02"],
    ["21", "2027-01-03"],
  ])(
    "names the last day that still has some: %s on hand, at ten a day, last until %s",
    (onHand, day) => {
      const tenADay = sales({ units: ["310", "300", "310"] });
      expect(cover(onHand, tenADay).facts().runsOutOn).toBe(day);
    },
  );

  it("gives today when the stock lasts for less than a day", () => {
    const few = cover("3", sales({ units: ["400", "300", "300"] }));
    expect(few.facts()).toMatchObject({
      state: "lasts",
      monthsOfCover: "0.0",
      runsOutOn: TODAY,
    });
  });

  it("gives the months but no day when that day is more than ten years off", () => {
    const slow = sales({ units: ["0", "0", "1"] });
    // One in 92 days: 39 last for 3,588 days, and 40 for 3,680.
    expect(cover("39", slow).facts()).toMatchObject({
      monthsOfCover: "117.0",
      runsOutOn: "2036-10-27",
    });
    expect(cover("40", slow).facts()).toMatchObject({
      monthsOfCover: "120.0",
      runsOutOn: null,
    });
  });
});

describe("when nobody can say how long it lasts", () => {
  it("says that nothing was sold, with stock or without", () => {
    for (const units of [
      ["0", "0", "0"],
      // More came back than went out.
      ["0", "-4", "0"],
    ]) {
      for (const onHand of ["205", "0"]) {
        const facts = cover(onHand, sales({ units })).facts();
        expect(facts).toMatchObject({ state: "unsold", ...NO_FIGURE });
      }
    }
    expect(
      cover("205", sales({ units: ["0", "0", "0"] })).facts(),
    ).toMatchObject({ sold3m: "0.00", runRate3m: "0.0", firstSoldIn: null });
  });

  it("calls an item new while its first sale is inside the three months, and no longer", () => {
    for (const firstSoldIn of ["2026-10", "2026-12"]) {
      expect(cover("203", sales({ firstSoldIn })).facts()).toMatchObject({
        state: "new",
        ...NO_FIGURE,
        sold3m: "30.00",
        firstSoldIn,
      });
    }
    expect(
      cover("203", sales({ firstSoldIn: "2026-09" })).facts(),
    ).toMatchObject({ state: "lasts", firstSoldIn: null });
  });

  it("says that its sales could not be read, and gives no figure of them", () => {
    expect(cover("12", null).facts()).toEqual({
      state: "unread",
      monthsOfCover: null,
      sold3m: null,
      runRate3m: null,
      runsOutOn: null,
      firstSoldIn: null,
    });
  });
});

describe("an item with none left", () => {
  it("is out, however long it has sold, and has no day to come", () => {
    for (const onHand of ["0", "-5"]) {
      for (const firstSoldIn of ["2025-01", "2026-11"]) {
        expect(cover(onHand, sales({ firstSoldIn })).facts()).toMatchObject({
          state: "out",
          monthsOfCover: "0.0",
          runsOutOn: null,
          firstSoldIn: null,
        });
      }
    }
  });
});

describe("what the list sorts and narrows by", () => {
  const hundredAMonth = sales({ units: ["100", "100", "100"] });

  it("tells two items apart that show the same figure", () => {
    const [sooner, later] = [
      cover("41", hundredAMonth),
      cover("44", hundredAMonth),
    ];
    expect(sooner.monthsOfCover).toBe(later.monthsOfCover);
    expect(Number(sooner.daysLeft)).toBeLessThan(Number(later.daysLeft));
  });

  it("puts an item with none left at no days, and gives none for one without a figure", () => {
    expect(cover("0").daysLeft).toBe(0);
    for (const sold of [
      null,
      sales({ units: ["0", "0", "0"] }),
      sales({ firstSoldIn: "2026-11" }),
    ]) {
      expect(cover("12", sold).daysLeft).toBeNull();
    }
  });

  it.each([
    ["0", "0.0", "under-1"],
    ["94", "0.9", "under-1"],
    ["95", "1.0", "1-to-3"],
    ["304", "3.0", "1-to-3"],
    ["305", "3.1", "over-3"],
  ])(
    "goes by the figure as it is shown: %s on hand is %s and %s",
    (onHand, shown, band) => {
      const item = cover(onHand, hundredAMonth);
      expect(item.monthsOfCover).toBe(shown);
      expect(item.band).toBe(band);
    },
  );

  it("keeps the items without a figure in a part of their own", () => {
    for (const sold of [
      null,
      sales({ units: ["0", "0", "0"] }),
      sales({ firstSoldIn: "2026-11" }),
    ]) {
      expect(cover("12", sold).band).toBe("unknown");
    }
  });

  it("gives a row the state and the figure alone", () => {
    const summary = cover("12").summary();
    expect(summary).toEqual({ state: "lasts", monthsOfCover: "1.2" });
    expect(stockCoverSummarySchema.parse(summary)).toEqual(summary);
  });
});
