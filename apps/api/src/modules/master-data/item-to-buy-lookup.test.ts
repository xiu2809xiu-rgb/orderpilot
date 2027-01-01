import { Logger } from "@nestjs/common";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeClock } from "../connectors/testing/fake-runtime.contract.js";
import type { MasterDataReader } from "./domain/master-data-reader.js";
import { ItemToBuyLookup } from "./item-to-buy-lookup.js";
import { MockBusinessCentralMasterData } from "./mock-business-central-master-data.js";
import { StockCoverLookup } from "./stock-cover-lookup.js";

const dataset = createSyntheticDataset({ referenceDate: "2027-01-01" });
const [item] = dataset.items;
if (!item) throw new Error("the set has no items");

/** The sample's own reader, with the parts that a test replaces. */
function lookup(
  patch: Partial<MasterDataReader> = {},
  clock = new FakeClock(Date.parse("2027-01-01T04:00:00.000Z")),
) {
  const reader = Object.assign(
    new MockBusinessCentralMasterData(() => dataset),
    patch,
  );
  return new ItemToBuyLookup(
    reader,
    new StockCoverLookup(reader, clock),
    clock,
  );
}

afterEach(() => vi.restoreAllMocks());

describe("an item as somebody starts to buy it", () => {
  it("is its card, its stock and how fast it sells, as its own page has them", async () => {
    expect(await lookup().find(item.no)).toEqual({
      no: item.no,
      description: item.description,
      unitCost: item.unitCost,
      inventory: item.inventory,
      qtyOnSalesOrder: item.qtyOnSalesOrder,
      qtyOnPurchOrder: item.qtyOnPurchOrder,
      cover: expect.objectContaining({
        state: "lasts",
        runRate3m: item.runRate3m,
        monthsOfCover: item.monthsOfCover,
      }) as unknown,
      readAt: new Date("2027-01-01T04:00:00.000Z"),
    });
  });

  it("is nobody's for a number that no item has", async () => {
    expect(await lookup().find("I-9999")).toBeNull();
    // The whole number counts, as everywhere: no item is found by a part of it.
    expect(await lookup().find(item.no.slice(0, -1))).toBeNull();
  });

  it("says when it was read by the moment before, so no figure is older than it says", async () => {
    const clock = new FakeClock(Date.parse("2027-01-01T04:00:00.000Z"));
    const mock = new MockBusinessCentralMasterData(() => dataset);
    const found = await lookup(
      {
        items: () => {
          clock.advance(5_000);
          return mock.items();
        },
      },
      clock,
    ).find(item.no);
    expect(found?.readAt).toEqual(new Date("2027-01-01T04:00:00.000Z"));
  });

  it("is still there when its sales cannot be read, and says so", async () => {
    vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    const found = await lookup({
      itemSales: () => Promise.reject(new Error("the history is away")),
    }).find(item.no);
    expect(found).toMatchObject({
      inventory: item.inventory,
      cover: { state: "unread", sold3m: null, runRate3m: null },
    });
  });

  it("does not answer when the cards cannot be read: no draft is better than one with no stock", async () => {
    await expect(
      lookup({
        items: () => Promise.reject(new Error("Business Central is away")),
      }).find(item.no),
    ).rejects.toThrow("Business Central is away");
  });
});
