import {
  createSyntheticDataset,
  historyMonths,
  plantedCases,
  salesHistory,
} from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import { OfflineConnector } from "../connectors/offline/offline-connector.js";
import { FakeClock } from "../connectors/testing/fake-runtime.contract.js";
import {
  ConnectorError,
  type SystemConnector,
} from "../connectors/domain/system-connector.js";
import { ConnectorMasterDataReader } from "./connector-master-data-reader.js";
import { MockBusinessCentralMasterData } from "./mock-business-central-master-data.js";
import { StockCoverLookup } from "./stock-cover-lookup.js";

const dataset = createSyntheticDataset();
const customerNo = dataset.customers[0]?.no ?? "";
const itemNos = dataset.items.slice(0, 5).map((i) => i.no);
const vendorNo = dataset.vendorBankAccounts[0]?.vendorNo ?? "";
const months = historyMonths(dataset.asOf).slice(-3);

function build(
  source = () => dataset,
  wrap?: (c: SystemConnector) => SystemConnector,
) {
  const offline = new OfflineConnector(source);
  return new ConnectorMasterDataReader(
    wrap ? wrap(offline) : offline,
    new MockBusinessCentralMasterData(source),
  );
}
const old = new MockBusinessCentralMasterData(() => dataset);

describe("ConnectorMasterDataReader over the offline connector", () => {
  const reader = build();

  it("answers items, stock figures included, as the old reader did", async () => {
    const answer = await reader.items();
    expect(answer).toHaveLength(300);
    expect(answer).toEqual(await old.items());
  });

  it("answers customers, vendors and bank accounts as the old reader did", async () => {
    expect(await reader.customers()).toEqual(await old.customers());
    expect(await reader.vendors()).toEqual(await old.vendors());
    for (const vendor of dataset.vendors) {
      expect(await reader.vendorBankAccounts(vendor.no)).toEqual(
        await old.vendorBankAccounts(vendor.no),
      );
    }
    expect((await reader.vendorBankAccounts(vendorNo)).length).toBeGreaterThan(
      0,
    );
  });

  it("keeps the app-owned kinds on the synthetic source", async () => {
    expect(await reader.salesOrders()).toEqual(await old.salesOrders());
    expect(await reader.purchaseOrders()).toEqual(await old.purchaseOrders());
    expect(await reader.lastAgreedPrices(customerNo, itemNos)).toEqual(
      await old.lastAgreedPrices(customerNo, itemNos),
    );
    expect(await reader.itemSales(itemNos, months)).toEqual(
      await old.itemSales(itemNos, months),
    );
  });

  describe("when the source has no stock row of its first item", () => {
    const withoutStock = build(undefined, (inner) => ({
      id: inner.id,
      label: inner.label,
      mock: inner.mock,
      stockBasis: inner.stockBasis,
      writable: inner.writable,
      supports: (kind) => inner.supports(kind),
      read: async (kind, query) => {
        const rows: readonly unknown[] = await inner.read(kind, query);
        return (kind === "stockLevels" ? rows.slice(1) : rows) as never;
      },
      health: () => inner.health(),
      readTogether: async (kinds) => {
        const all = (await inner.readTogether(kinds)) as unknown as Record<
          string,
          readonly unknown[] | undefined
        >;
        return { ...all, stockLevels: all.stockLevels?.slice(1) } as never;
      },
    }));

    it("gives it zero figures, in the order of the cards", async () => {
      const answer = await withoutStock.items();
      expect(answer.map((i) => i.no)).toEqual(dataset.items.map((i) => i.no));
      expect(answer[0]).toMatchObject({
        inventory: "0",
        qtyOnSalesOrder: "0",
        qtyOnPurchOrder: "0",
      });
      expect(answer[1]?.inventory).toBe(dataset.items[1]?.inventory);
    });

    it("says by its number, as the list does, that none is left", async () => {
      const clock = new FakeClock(Date.parse(`${dataset.asOf}T04:00:00.000Z`));
      const covers = new StockCoverLookup(withoutStock, clock);
      const listed = (await withoutStock.items()).slice(0, 2);
      const numbers = listed.map(({ no }) => no);
      const inTheList = await covers.forItems(numbers);
      const byNumber = await covers.coverOf(numbers);
      expect(listed.map((one) => inTheList(one).facts())).toEqual(
        numbers.map((no) => byNumber.get(no)),
      );
      expect(numbers.map((no) => byNumber.get(no)?.state)).toEqual([
        "out",
        "lasts",
      ]);
    });
  });
});

describe("one look at the source per call", () => {
  it("reads the source once for every method", async () => {
    const calls = { n: 0 };
    const reader = build(() => {
      calls.n += 1;
      return dataset;
    });
    const reads: [string, () => Promise<unknown>][] = [
      ["items", () => reader.items()],
      ["customers", () => reader.customers()],
      ["vendors", () => reader.vendors()],
      ["vendorBankAccounts", () => reader.vendorBankAccounts(vendorNo)],
      ["salesOrders", () => reader.salesOrders()],
      ["purchaseOrders", () => reader.purchaseOrders()],
      ["lastAgreedPrices", () => reader.lastAgreedPrices(customerNo, itemNos)],
      ["itemSales", () => reader.itemSales(itemNos, months)],
    ];
    for (const [name, call] of reads) {
      calls.n = 0;
      await call();
      expect(calls.n, name).toBe(1);
    }
  });

  it("joins a card and its stock from the same date when the set turns over", async () => {
    const tomorrow = createSyntheticDataset({ referenceDate: "2031-01-15" });
    const sets = [dataset, tomorrow];
    let n = 0;
    const reader = build(() => sets[Math.min(n++, 1)] ?? dataset);
    const answer = await reader.items();
    // A second look would have found the other date's stock beside this card.
    expect(answer.map((i) => i.inventory)).toEqual(
      dataset.items.map((i) => i.inventory),
    );
  });
});

describe("what the items sold", () => {
  const { lines } = salesHistory(dataset);
  const unitsIn = (itemNo: string, month: string) =>
    lines
      .filter((line) => line.itemNo === itemNo && line.date.startsWith(month))
      .reduce((units, line) => units + line.quantity, 0);

  it("adds up the history, one figure for each month asked for and in that order", async () => {
    const newestFirst = [...months].reverse();
    const sales = await old.itemSales(itemNos, newestFirst);
    expect(sales.map(({ itemNo }) => itemNo)).toEqual(itemNos);
    for (const { itemNo, units } of sales) {
      expect(units).toEqual(
        newestFirst.map((month) => String(unitsIn(itemNo, month))),
      );
    }
    expect(sales.some(({ units }) => units.some((sold) => sold !== "0"))).toBe(
      true,
    );
  });

  it("gives the month of the first sale, which may be long before them", async () => {
    const { fresh, stopped } = plantedCases(dataset).stockCover;
    const sales = await old.itemSales([fresh.no, stopped.no], months);
    for (const { itemNo, firstSoldIn } of sales) {
      const dates = lines
        .filter((line) => line.itemNo === itemNo)
        .map((line) => line.date)
        .sort();
      expect(firstSoldIn).toBe(dates[0]?.slice(0, 7));
    }
    expect(sales[0]?.firstSoldIn).toBe(months[1]);
    expect(sales[1]?.firstSoldIn).toBe(historyMonths(dataset.asOf)[0]);
  });

  it("refuses a month that the history does not hold, because no sales would be a lie", async () => {
    const thisMonth = dataset.asOf.slice(0, 7);
    await expect(
      old.itemSales(itemNos, [...months, thisMonth]),
    ).rejects.toThrow(`does not hold ${thisMonth}`);
  });

  it("answers an item once, and leaves out one that it does not know", async () => {
    const [known] = itemNos;
    if (!known) throw new Error("no item");
    const sales = await old.itemSales([known, "I-9999", known], months);
    expect(sales.map(({ itemNo }) => itemNo)).toEqual([known]);
  });
});

describe("a connector failure", () => {
  const failing: SystemConnector = {
    id: "down",
    label: "Down",
    mock: true,
    stockBasis: "net-of-held-out",
    writable: false,
    supports: () => true,
    read: () => Promise.reject(new ConnectorError("timeout", true)),
    readTogether: () => Promise.reject(new ConnectorError("network", true)),
    health: () => Promise.reject(new ConnectorError("network", true)),
  };
  const reader = new ConnectorMasterDataReader(
    failing,
    new MockBusinessCentralMasterData(() => dataset),
  );

  it("reaches every caller as the same typed error, 503 with no details", async () => {
    for (const call of [
      () => reader.items(),
      () => reader.customers(),
      () => reader.vendors(),
      () => reader.vendorBankAccounts(vendorNo),
    ]) {
      const error: unknown = await call().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ConnectorError);
      expect(error).toMatchObject({
        code: "UPSTREAM_UNAVAILABLE",
        httpStatus: 503,
        details: null,
        retryable: true,
      });
    }
  });

  it("does not touch the kinds the app owns", async () => {
    expect(await reader.purchaseOrders()).toEqual(await old.purchaseOrders());
    expect(await reader.itemSales(itemNos, months)).toEqual(
      await old.itemSales(itemNos, months),
    );
  });
});
