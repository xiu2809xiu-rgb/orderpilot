import { Logger } from "@nestjs/common";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeClock } from "../connectors/testing/fake-runtime.contract.js";
import type { MasterDataReader } from "./domain/master-data-reader.js";
import { MockBusinessCentralMasterData } from "./mock-business-central-master-data.js";
import { StockCoverLookup } from "./stock-cover-lookup.js";

const dataset = createSyntheticDataset({ referenceDate: "2027-01-01" });
const [item, other] = dataset.items;
if (!item || !other) throw new Error("the set has no items");

/** The sample's own reader, with the parts that a test replaces. */
function lookup(
  patch: Partial<MasterDataReader> = {},
  at = "2027-01-01T04:00:00.000Z",
) {
  const reader = Object.assign(
    new MockBusinessCentralMasterData(() => dataset),
    patch,
  );
  return new StockCoverLookup(reader, new FakeClock(Date.parse(at)));
}

afterEach(() => vi.restoreAllMocks());

describe("how long the stock lasts, for whoever asks by item number", () => {
  it("gives the run rate and the months of cover that the sample keeps for its SPRs", async () => {
    const covers = await lookup().coverOf([item.no, other.no]);
    expect([...covers.keys()]).toEqual([item.no, other.no]);
    for (const { no, runRate3m, monthsOfCover } of [item, other]) {
      expect(covers.get(no)).toMatchObject({
        state: "lasts",
        runRate3m,
        monthsOfCover,
      });
    }
  });

  it("answers an item once, and leaves out one that the source has no stock of", async () => {
    const covers = await lookup().coverOf([item.no, "I-9999", item.no]);
    expect([...covers.keys()]).toEqual([item.no]);
  });

  it("asks for the last three full months by the day it is in Singapore", async () => {
    const asked: (readonly string[])[] = [];
    const itemSales: MasterDataReader["itemSales"] = (_items, months) => {
      asked.push(months);
      return Promise.resolve([]);
    };
    // One minute before the year turns there, and the minute it does.
    for (const at of ["2026-12-31T15:59:00.000Z", "2026-12-31T16:00:00.000Z"]) {
      await lookup({ itemSales }, at).coverOf([item.no]);
    }
    expect(asked).toEqual([
      ["2026-09", "2026-10", "2026-11"],
      ["2026-10", "2026-11", "2026-12"],
    ]);
  });

  it("still answers when the sales cannot be read: each item says so, and the log says why", async () => {
    const warn = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined);
    const error = new Error("the history is away");
    const covers = await lookup({
      itemSales: () => Promise.reject(error),
    }).coverOf([item.no, other.no]);
    expect([...covers.values()].map(({ state }) => state)).toEqual([
      "unread",
      "unread",
    ]);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { err: error },
      expect.stringContaining("could not be read"),
    );
  });

  it("says it of the one item that the history does not hold", async () => {
    const mock = new MockBusinessCentralMasterData(() => dataset);
    const covers = await lookup({
      itemSales: async (itemNos, months) =>
        (await mock.itemSales(itemNos, months)).filter(
          ({ itemNo }) => itemNo !== other.no,
        ),
    }).coverOf([item.no, other.no]);
    expect(covers.get(item.no)?.state).toBe("lasts");
    expect(covers.get(other.no)?.state).toBe("unread");
  });

  it("does not hide that the stock itself cannot be read", async () => {
    const away = lookup({
      stockLevelsOf: () => Promise.reject(new Error("the source is away")),
    });
    await expect(away.coverOf([item.no])).rejects.toThrow("the source is away");
  });
});
