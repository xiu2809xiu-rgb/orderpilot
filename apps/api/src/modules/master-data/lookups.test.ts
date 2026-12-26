import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import {
  ConnectorError,
  type SystemConnector,
} from "../connectors/domain/system-connector.js";
import { OfflineConnector } from "../connectors/offline/offline-connector.js";
import { ConnectorMasterDataReader } from "./connector-master-data-reader.js";
import type { MasterDataReader } from "./domain/master-data-reader.js";
import { StockPosition } from "./domain/stock-position.js";
import { ItemLookup } from "./item-lookup.js";
import { MockBusinessCentralMasterData } from "./mock-business-central-master-data.js";
import { PoMasterLists } from "./po-master-lists.js";
import { StockLookup } from "./stock-lookup.js";

const dataset = createSyntheticDataset();
const appOwned = new MockBusinessCentralMasterData(() => dataset);

/** A reader that says which of the item reads were made, and with what. */
function spyReader(): {
  reader: MasterDataReader;
  calls: { items: number; itemCards: number; stockLevelsOf: string[][] };
} {
  const calls = { items: 0, itemCards: 0, stockLevelsOf: [] as string[][] };
  const inner = new ConnectorMasterDataReader(
    new OfflineConnector(() => dataset),
    appOwned,
  );
  const reader = new Proxy(inner, {
    get(target, name, receiver: unknown) {
      if (name === "items") {
        return () => {
          calls.items += 1;
          return target.items();
        };
      }
      if (name === "itemCards") {
        return () => {
          calls.itemCards += 1;
          return target.itemCards();
        };
      }
      if (name === "stockLevelsOf") {
        return (itemNos: readonly string[]) => {
          calls.stockLevelsOf.push([...itemNos]);
          return target.stockLevelsOf(itemNos);
        };
      }
      return Reflect.get(target, name, receiver) as unknown;
    },
  });
  return { reader, calls };
}

describe("StockLookup", () => {
  it("asks for the items it was given and nothing else", async () => {
    const { reader, calls } = spyReader();
    const answer = await new StockLookup(reader).availableStockOf([
      "I-0002",
      "I-0001",
      "I-0002",
    ]);
    expect(calls.stockLevelsOf).toEqual([["I-0002", "I-0001"]]);
    expect(calls.items).toBe(0);
    expect(calls.itemCards).toBe(0);
    expect([...answer.keys()]).toEqual(["I-0002", "I-0001"]);
  });

  it("answers the figure the whole list gives, for 300 of 300 items checked in tens", async () => {
    const { reader } = spyReader();
    const lookup = new StockLookup(reader);
    const all = await appOwned.items();
    expect(all).toHaveLength(300);
    let checked = 0;
    for (let at = 0; at < all.length; at += 10) {
      const batch = all.slice(at, at + 10);
      const answer = await lookup.availableStockOf(batch.map((i) => i.no));
      for (const item of batch) {
        expect(answer.get(item.no), item.no).toBe(
          new StockPosition(item, []).availableStock,
        );
        checked += 1;
      }
    }
    expect(checked).toBe(300);
  });

  it("leaves an item that is not there out of the answer", async () => {
    const { reader } = spyReader();
    const answer = await new StockLookup(reader).availableStockOf([
      "I-0001",
      "I-9999",
    ]);
    expect([...answer.keys()]).toEqual(["I-0001"]);
  });
});

describe("ItemLookup and PoMasterLists", () => {
  it("read cards only, and give what the whole list gave", async () => {
    const { reader, calls } = spyReader();
    const all = await appOwned.items();
    const details = await new ItemLookup(reader).detailsOf(
      all.map((i) => i.no),
    );
    const lists = await new PoMasterLists(reader).items();
    expect(calls.items).toBe(0);
    expect(calls.stockLevelsOf).toEqual([]);
    expect(calls.itemCards).toBe(2);
    expect(details.size).toBe(300);
    for (const item of all) {
      expect(details.get(item.no)).toEqual({
        description: item.description,
        unitPrice: item.unitPrice,
      });
    }
    expect(lists).toEqual(
      all.map((i) => ({
        no: i.no,
        partNumber: i.partNumber,
        vendorItemNo: i.vendorItemNo,
        description: i.description,
      })),
    );
  });
});

describe("a connector failure", () => {
  const failing: SystemConnector = {
    id: "down",
    label: "Down",
    mock: true,
    stockBasis: "all-open-lines",
    writable: false,
    supports: () => true,
    read: () => Promise.reject(new ConnectorError("timeout", true)),
    readTogether: () => Promise.reject(new ConnectorError("network", true)),
    health: () => Promise.reject(new ConnectorError("network", true)),
  };
  const reader = new ConnectorMasterDataReader(failing, appOwned);

  it("still reaches the order form as the one 503", async () => {
    for (const work of [
      () => new StockLookup(reader).availableStockOf(["I-0001"]),
      () => new ItemLookup(reader).detailsOf(["I-0001"]),
      () => new PoMasterLists(reader).items(),
    ]) {
      await expect(work()).rejects.toMatchObject({
        code: "UPSTREAM_UNAVAILABLE",
      });
    }
  });
});
