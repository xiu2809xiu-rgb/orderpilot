import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it } from "vitest";
import { OfflineConnector } from "../connectors/offline/offline-connector.js";
import {
  ConnectorError,
  type SystemConnector,
} from "../connectors/domain/system-connector.js";
import { ConnectorMasterDataReader } from "./connector-master-data-reader.js";
import { MockBusinessCentralMasterData } from "./mock-business-central-master-data.js";

const dataset = createSyntheticDataset();
const customerNo = dataset.customers[0]?.no ?? "";
const itemNos = dataset.items.slice(0, 5).map((i) => i.no);
const vendorNo = dataset.vendorBankAccounts[0]?.vendorNo ?? "";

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
    expect(await reader.sprs()).toEqual(await old.sprs());
    expect(await reader.lastAgreedPrices(customerNo, itemNos)).toEqual(
      await old.lastAgreedPrices(customerNo, itemNos),
    );
  });

  it("gives an item with no stock row zero figures, in the order of its cards", async () => {
    const withoutStock = build(undefined, (inner) => ({
      id: inner.id,
      label: inner.label,
      mock: inner.mock,
      stockBasis: inner.stockBasis,
      writable: inner.writable,
      supports: (kind) => inner.supports(kind),
      read: (kind, query) => inner.read(kind, query),
      health: () => inner.health(),
      readTogether: async (kinds) => {
        const all = (await inner.readTogether(kinds)) as unknown as Record<
          string,
          readonly unknown[] | undefined
        >;
        return { ...all, stockLevels: all.stockLevels?.slice(1) } as never;
      },
    }));
    const answer = await withoutStock.items();
    expect(answer.map((i) => i.no)).toEqual(dataset.items.map((i) => i.no));
    expect(answer[0]).toMatchObject({
      inventory: "0",
      qtyOnSalesOrder: "0",
      qtyOnPurchOrder: "0",
    });
    expect(answer[1]?.inventory).toBe(dataset.items[1]?.inventory);
  });
});

describe("one look at the source per call", () => {
  it("reads the source once for every method", async () => {
    const calls = { n: 0 };
    const reader = build(() => {
      calls.n += 1;
      return dataset;
    });
    const calls8: [string, () => Promise<unknown>][] = [
      ["items", () => reader.items()],
      ["customers", () => reader.customers()],
      ["vendors", () => reader.vendors()],
      ["vendorBankAccounts", () => reader.vendorBankAccounts(vendorNo)],
      ["salesOrders", () => reader.salesOrders()],
      ["purchaseOrders", () => reader.purchaseOrders()],
      ["sprs", () => reader.sprs()],
      ["lastAgreedPrices", () => reader.lastAgreedPrices(customerNo, itemNos)],
    ];
    for (const [name, call] of calls8) {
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
    expect(await reader.sprs()).toEqual(await old.sprs());
  });
});
