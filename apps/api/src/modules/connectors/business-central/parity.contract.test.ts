import type { SyntheticDataset } from "@orderpilot/synthetic-data";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Secret } from "../../../common/secret.js";
import { OfflineConnector } from "../offline/offline-connector.js";
import { fakeRuntime } from "../testing/fake-runtime.contract.js";
import { RealisticFront } from "../testing/realistic-front.contract.js";
import {
  startMock,
  type StartedMock,
} from "../testing/start-mock-business-central.contract.js";
import { stockOracleOf } from "../testing/stock-oracle.contract.js";
import { BusinessCentralConnector } from "./business-central-connector.js";

interface Rig {
  mock: StartedMock;
  front: RealisticFront;
  adapter: BusinessCentralConnector;
  offline: OfflineConnector;
}

async function rig(tweak?: (dataset: SyntheticDataset) => void): Promise<Rig> {
  const mock = await startMock(tweak === undefined ? {} : { tweak });
  const front = await new RealisticFront(mock.base).start();
  const adapter = new BusinessCentralConnector(
    {
      apiUrl: front.apiUrl,
      tokenUrl: front.tokenUrl,
      scope: "https://api.businesscentral.dynamics.com/.default",
      company: "SPECTRA-MOCK",
      clientId: mock.clientId,
      clientSecret: new Secret(mock.clientSecret),
      timeoutMs: 5000,
      maxAttempts: 2,
      operationDeadlineMs: 60_000,
      maxRows: 50_000,
      cacheSeconds: 30,
      mock: true,
    },
    { runtime: fakeRuntime(), log: { warn: () => undefined } },
  );
  // The offline connector reads the very dataset the mock was built from.
  return {
    mock,
    front,
    adapter,
    offline: new OfflineConnector(() => mock.dataset),
  };
}

async function stop(r: Rig): Promise<void> {
  await r.front.stop();
  await r.mock.close();
}

describe("parity with the offline connector, on the seed", () => {
  let r: Rig;
  beforeAll(async () => {
    r = await rig();
  });
  afterAll(async () => {
    await stop(r);
  });

  it("returns the same customers, vendors, bank accounts and item cards, record by record", async () => {
    for (const kind of [
      "customers",
      "vendors",
      "vendorBankAccounts",
      "items",
    ] as const) {
      const [got, want] = await Promise.all([
        r.adapter.read(kind),
        r.offline.read(kind),
      ]);
      expect(got.length, kind).toBe(want.length);
      expect(got, kind).toEqual(want);
    }
  });

  it("returns the same inventory and Qty. on Purch. Order for 300 of 300 items", async () => {
    const [got, want] = await Promise.all([
      r.adapter.read("stockLevels"),
      r.offline.read("stockLevels"),
    ]);
    expect(got).toHaveLength(300);
    expect(got.map((s) => s.itemNo)).toEqual(want.map((s) => s.itemNo));
    got.forEach((stock, at) => {
      expect(stock.inventory, stock.itemNo).toBe(want[at]?.inventory);
      expect(stock.qtyOnPurchOrder, stock.itemNo).toBe(
        want[at]?.qtyOnPurchOrder,
      );
    });
  });

  it("returns the oracle's Qty. on Sales Order, and differs from offline only for the held-out items", async () => {
    const oracle = stockOracleOf(r.mock.dataset);
    const [got, want] = await Promise.all([
      r.adapter.read("stockLevels"),
      r.offline.read("stockLevels"),
    ]);
    const differing: string[] = [];
    got.forEach((stock, at) => {
      const expected = String(oracle.onSalesOrder.get(stock.itemNo) ?? 0);
      expect(stock.qtyOnSalesOrder, stock.itemNo).toBe(expected);
      if (stock.qtyOnSalesOrder !== want[at]?.qtyOnSalesOrder)
        differing.push(stock.itemNo);
    });
    // Why a figure differs: offline counts every open line of every order,
    // while Business Central counts the open lines of the orders it holds,
    // whatever their status. So an item differs when it has an open line on an
    // order that is not in Business Central yet (no status), or is a short
    // line held for its SPR (offline leaves it out as demand under review).
    const apart = new Set(
      r.mock.dataset.orders.flatMap((order) => {
        const apartOrder = order.header.navisionStatus === null;
        return order.lines
          .filter((l) => l.type === "Item" && Number(l.qtyToShip) > 0)
          .filter((l) => apartOrder || order.stockShortfall?.itemNo === l.no)
          .map((l) => l.no);
      }),
    );
    for (const itemNo of differing)
      expect(apart.has(itemNo), itemNo).toBe(true);
    // The expected set comes from the oracle's arithmetic over the orders and
    // the offline figure of the dataset, with no adapter output in it: the
    // adapter differs for exactly these items and equals offline for the rest.
    const expectedDiffering = r.mock.dataset.items
      .filter(
        (item) =>
          String(oracle.onSalesOrder.get(item.no) ?? 0) !==
          item.qtyOnSalesOrder,
      )
      .map((item) => item.no);
    expect(differing).toEqual(expectedDiffering);
    expect(expectedDiffering.length).toBeGreaterThan(0);
    console.info(
      `stock parity: ${String(differing.length)} of 300 items differ: ${differing.join(" ")}`,
    );
  });
});

/** One record of each kind, every mapped field holding a different value, so a swap fails by field name. */
function tweakEveryField(dataset: SyntheticDataset): void {
  const customer = dataset.customers[0];
  const vendor = dataset.vendors[0];
  const bank = dataset.vendorBankAccounts[0];
  const item = dataset.items[0];
  const otherVendor = dataset.vendors[1];
  if (!customer || !vendor || !bank || !item || !otherVendor)
    throw new Error("seed is too small");
  Object.assign(customer, {
    name: "Tweak Trading Pte",
    countryRegionCode: "VN",
    currencyCode: "EUR",
    paymentTermsCode: "NET 45",
    addressLine1: "9 Tweak Road",
    addressLine2: "Unit 7",
    city: "Hanoi",
    state: "HN",
    postalCode: "10000",
    taxRegistrationNumber: "TAX-TWEAK-9",
    creditLimitLcy: "123456.78",
    balanceLcy: "98765.43",
  });
  Object.assign(vendor, {
    name: "Tweak Vendor Ltd",
    currencyCode: "SGD",
    paymentTermsCode: "NET 60",
    balanceLcy: "4321.09",
  });
  Object.assign(bank, {
    code: "TWK1",
    name: "Tweak Bank (not a real bank)",
    bankAccountNo: "000999000111",
    swiftCode: "TWEAKXX1",
    iban: "XX99TWEAK0001",
  });
  Object.assign(item, {
    description: "Tweak Switch 24",
    brand: "TweakBrand",
    partNumber: "TW-0001",
    category: item.category === "SECURITY" ? "PCS" : "SECURITY",
    unitPrice: "321.45",
    unitCost: "123.45",
    inventory: "77",
    vendorNo: otherVendor.no,
    vendorItemNo: "VI-TWEAK-1",
  });
}

describe("parity with every mapped field distinct (a swapped field cannot hide)", () => {
  let r: Rig;
  beforeAll(async () => {
    r = await rig(tweakEveryField);
  });
  afterAll(async () => {
    await stop(r);
  });

  it("maps each customer field to its own record key", async () => {
    const no = r.mock.dataset.customers[0]?.no ?? "";
    const got = (await r.adapter.read("customers")).find((c) => c.no === no);
    expect(got).toEqual({
      no,
      name: "Tweak Trading Pte",
      countryRegionCode: "VN",
      currencyCode: "EUR",
      paymentTermsCode: "NET 45",
      addressLine1: "9 Tweak Road",
      addressLine2: "Unit 7",
      city: "Hanoi",
      state: "HN",
      postalCode: "10000",
      taxRegistrationNumber: "TAX-TWEAK-9",
      creditLimitLcy: "123456.78",
      balanceLcy: "98765.43",
    });
    expect(got).toEqual(
      (await r.offline.read("customers")).find((c) => c.no === no),
    );
  });

  it("maps each vendor, bank account and item field to its own record key", async () => {
    const { dataset } = r.mock;
    const vendorNo = dataset.vendors[0]?.no ?? "";
    const vendor = (await r.adapter.read("vendors")).find(
      (v) => v.no === vendorNo,
    );
    expect(vendor).toEqual({
      no: vendorNo,
      name: "Tweak Vendor Ltd",
      currencyCode: "SGD",
      paymentTermsCode: "NET 60",
      balanceLcy: "4321.09",
    });
    const bankNo = dataset.vendorBankAccounts[0]?.vendorNo ?? "";
    const banks = await r.adapter.read("vendorBankAccounts", {
      vendorNo: bankNo,
    });
    expect(banks.find((b) => b.code === "TWK1")).toEqual({
      code: "TWK1",
      name: "Tweak Bank (not a real bank)",
      bankAccountNo: "000999000111",
      swiftCode: "TWEAKXX1",
      iban: "XX99TWEAK0001",
    });
    const itemNo = dataset.items[0]?.no ?? "";
    const card = (await r.adapter.read("items")).find((i) => i.no === itemNo);
    expect(card).toEqual({
      no: itemNo,
      description: "Tweak Switch 24",
      partNumber: "TW-0001",
      brand: "TweakBrand",
      category: dataset.items[0]?.category,
      baseUnitOfMeasure: "PCS",
      unitPrice: "321.45",
      unitCost: "123.45",
      vendorNo: dataset.vendors[1]?.no,
      vendorItemNo: "VI-TWEAK-1",
    });
    expect(card?.category).toMatch(/^(SECURITY|PCS)$/);
    const stock = (await r.adapter.read("stockLevels")).find(
      (s) => s.itemNo === itemNo,
    );
    expect(stock?.inventory).toBe("77");
    for (const kind of ["vendors", "items"] as const) {
      expect(await r.adapter.read(kind)).toEqual(await r.offline.read(kind));
    }
    expect(await r.adapter.read("vendorBankAccounts")).toEqual(
      await r.offline.read("vendorBankAccounts"),
    );
  });
});

describe("a hand-written stock case", () => {
  const ITEM_INDEX = 1;
  let r: Rig;
  let itemNo = "";

  const line = (
    type: "Item" | "Comment",
    no: string,
    quantity: number,
    shipped: number,
  ) => ({
    type,
    no,
    description: "hand-written line",
    quantity: String(quantity),
    unitPrice: "1.00",
    lineAmount: String(quantity),
    qtyToShip: String(quantity - shipped),
    quantityShipped: String(shipped),
  });

  /**
   * Item X gets exactly three lines: 10 ordered of which 4 shipped on a
   * Released order (6 still to ship), a Comment line of 99 on that same order
   * (not an Item line), and 50 on a Pending Approval order (In Review: it
   * counts too, because Business Central's flowfield has no status filter).
   * Expected Qty. on Sales Order: 6 + 50 = 56, written out by hand.
   */
  function tweak(dataset: SyntheticDataset): void {
    const item = dataset.items[ITEM_INDEX];
    if (!item) throw new Error("seed is too small");
    itemNo = item.no;
    for (const order of dataset.orders) {
      order.lines = order.lines.filter((l) => l.no !== itemNo);
    }
    const inMock = dataset.orders.filter(
      (o) =>
        o.header.navisionStatus !== null &&
        o.sampleScreenState !== "sample-invoiced" &&
        o.sampleScreenState !== "sample-closed",
    );
    const released = inMock.find((o) => o.header.navisionStatus === "Released");
    const review = inMock.find(
      (o) => o.header.navisionStatus === "Pending Approval",
    );
    if (!released || !review) throw new Error("seed has no such orders");
    released.lines.push(
      line("Item", itemNo, 10, 4),
      line("Comment", itemNo, 99, 0),
    );
    review.lines.push(line("Item", itemNo, 50, 0));
  }

  beforeAll(async () => {
    r = await rig(tweak);
  });
  afterAll(async () => {
    await stop(r);
  });

  it("counts the open part of each Item line, on the released and the In Review order alike", async () => {
    const stock = (await r.adapter.read("stockLevels")).find(
      (s) => s.itemNo === itemNo,
    );
    expect(stock?.qtyOnSalesOrder).toBe("56");
    // The oracle agrees, from the orders, by its own arithmetic.
    expect(stockOracleOf(r.mock.dataset).onSalesOrder.get(itemNo)).toBe(56);
  });

  it("still leaves the Comment line out when the tenant ignores the filter, by the guard in code", async () => {
    r.front.ignoreFilterOn("salesOrderLines", "purchaseOrderLines");
    const mark = r.front.requests.length;
    const stock = (await r.adapter.read("stockLevels")).find(
      (s) => s.itemNo === itemNo,
    );
    const sent = r.front.requests
      .slice(mark)
      .filter((q) => q.path.endsWith("/salesOrderLines"));
    // The first request still carries the filter: only the tenant ignored it
    // (a later page's link is the tenant's own, and has no filter in it).
    expect(sent[0]?.query.$filter).toBe("lineType eq 'Item'");
    expect(stock?.qtyOnSalesOrder).toBe("56");
  });
});
