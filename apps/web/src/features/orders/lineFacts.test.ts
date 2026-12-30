import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  getMasterDataAvailableStockQueryKey,
  getMasterDataLastPricesQueryKey,
} from "@/lib/api/generated/endpoints/master-data/master-data";
import type {
  MasterDataAvailableStock200,
  MasterDataLastPrices200,
} from "@/lib/api/generated/model";
import { must } from "@/test/must";
import { askedItems, itemsOn, lastPriceIn, withKnownFacts } from "./lineFacts";
import { fromDetail } from "./orderFormValues";
import { draftDetail, maskedPrice } from "./orderTestKit";

const STOCK: MasterDataAvailableStock200 = {
  data: [{ itemNo: "I-0001", availableStock: "40.000", unit: "PCS" }],
  meta: { mock: true },
};
const PRICES: MasterDataLastPrices200 = {
  data: [
    {
      itemNo: "I-0001",
      price: { ...maskedPrice, masked: false, value: "17.90", reason: null },
      agreedOn: "2026-10-14",
      documentNo: "SO-0007",
    },
  ],
  meta: { mock: true },
};
const LAST = {
  price: "17.90",
  agreedOn: "2026-10-14",
  documentNo: "SO-0007",
};
const STOCK_KEY = getMasterDataAvailableStockQueryKey({ itemNos: "I-0001" });
const PRICES_KEY = getMasterDataLastPricesQueryKey("C-0001", {
  itemNos: "I-0001",
});

describe("what the look-ups are asked for", () => {
  it("is every item once, in one order, whatever the order of the lines", () => {
    expect(askedItems(["I-0007", "I-0001", "I-0007"])).toBe("I-0001,I-0007");
    expect(
      itemsOn([
        { item: { number: "I-0007", name: "Hub" } },
        { item: null },
        { item: { number: "I-0001", name: "Mouse" } },
      ]),
    ).toBe("I-0001,I-0007");
    expect(itemsOn([{ item: null }])).toBe("");
  });
});

describe("the last price of an item in an answer", () => {
  it("is the price with its day and its document, or none, or nothing when it is masked", () => {
    expect(lastPriceIn(PRICES, "I-0001")).toEqual(LAST);
    expect(lastPriceIn(PRICES, "I-0002")).toBe("none");
    const masked = {
      ...PRICES,
      data: PRICES.data.map((entry) => ({ ...entry, price: maskedPrice })),
    };
    expect(lastPriceIn(masked, "I-0001")).toBeNull();
  });
});

describe("the values a form opens with", () => {
  const values = fromDetail(draftDetail());
  const lineOf = (client: QueryClient, masked = false) =>
    must(withKnownFacts(client, values, masked).lines[0]);

  it("are left as they are while nothing is known", () => {
    expect(withKnownFacts(new QueryClient(), values, false)).toBe(values);
  });

  it("hold the stock, the unit and the last price that are known", () => {
    const client = new QueryClient();
    client.setQueryData(STOCK_KEY, STOCK);
    client.setQueryData(PRICES_KEY, PRICES);
    expect(lineOf(client)).toEqual({
      ...values.lines[0],
      unit: "PCS",
      availableStock: "40.000",
      lastPrice: LAST,
    });
  });

  it("hold the last price when only that is known", () => {
    const client = new QueryClient();
    client.setQueryData(PRICES_KEY, PRICES);
    expect(lineOf(client)).toEqual({ ...values.lines[0], lastPrice: LAST });
  });

  it("say nothing of a price that only the stock is known for", () => {
    const client = new QueryClient();
    client.setQueryData(STOCK_KEY, STOCK);
    expect(lineOf(client)).not.toHaveProperty("lastPrice");
  });

  it("hold no price for somebody who may not see one", () => {
    const client = new QueryClient();
    client.setQueryData(STOCK_KEY, STOCK);
    client.setQueryData(PRICES_KEY, PRICES);
    expect(lineOf(client, true)).not.toHaveProperty("lastPrice");
    expect(lineOf(client, true).availableStock).toBe("40.000");
  });

  it("hold no answer whose question has failed since", () => {
    const client = new QueryClient();
    client.setQueryData(STOCK_KEY, STOCK);
    must(client.getQueryCache().find({ queryKey: STOCK_KEY })).setState({
      status: "error",
    });
    expect(lineOf(client).availableStock).toBeNull();
  });

  it("leave a line without an item alone", () => {
    const client = new QueryClient();
    client.setQueryData(STOCK_KEY, STOCK);
    const [first] = values.lines;
    const blank = { ...must(first), lineId: "blank", item: null };
    const opened = withKnownFacts(
      client,
      { ...values, lines: [must(first), blank] },
      false,
    );
    expect(opened.lines[1]).toBe(blank);
  });
});
