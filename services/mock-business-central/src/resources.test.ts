import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, startHarness, type Harness } from "./test-harness.js";

type Rows = Record<string, unknown>[];

describe("the resources of API v2.0", () => {
  let h: Harness;
  let api: Client;
  beforeAll(async () => {
    h = await startHarness();
    api = new Client(h);
  });
  afterAll(async () => {
    await h.close();
  });

  it("serves one company, named as a mock", async () => {
    const list = await api.send("GET", `${h.base}/api/v2.0/companies`);
    const value = list.body.value as Rows;
    expect(value).toHaveLength(1);
    expect(String(value[0]?.displayName)).toContain("Mock");
    const one = await api.send(
      "GET",
      `${h.base}/api/v2.0/companies(${h.companyId})`,
    );
    expect(one.body.id).toBe(h.companyId);
    const other = await api.send(
      "GET",
      `${h.base}/api/v2.0/companies(00000000-0000-4000-8000-000000000000)`,
    );
    expect(other.status).toBe(404);
  });

  it("serves the customers with the names of API v2.0, from the dataset", async () => {
    const rows = await api.all("customers");
    expect(rows).toHaveLength(h.dataset.customers.length);
    const first = h.dataset.customers[0];
    const served = rows.find((r) => r.number === first?.no);
    expect(served).toMatchObject({
      number: first?.no,
      displayName: first?.name,
      addressLine1: first?.addressLine1,
      taxRegistrationNumber: first?.taxRegistrationNumber,
      country: first?.countryRegionCode,
      currencyCode: "USD",
      balance: Number(first?.balanceLcy),
    });
    expect(String(served?.id)).toMatch(/^[0-9a-f-]{36}$/u);
  });

  it("serves the vendors from the dataset", async () => {
    const rows = await api.all("vendors");
    expect(rows.map((r) => r.number)).toEqual(
      h.dataset.vendors.map((v) => v.no),
    );
    expect(rows[0]).toMatchObject({ displayName: h.dataset.vendors[0]?.name });
  });

  it("serves every item with its inventory, and no quantities on order", async () => {
    const rows = await api.all("items");
    expect(rows).toHaveLength(h.dataset.items.length);
    for (const item of h.dataset.items) {
      const served = rows.find((r) => r.number === item.no);
      expect(served?.inventory).toBe(Number(item.inventory));
      expect(served?.unitPrice).toBe(Number(item.unitPrice));
      expect(served?.partNumber).toBe(item.partNumber);
    }
    expect(rows[0]).not.toHaveProperty("qtyOnSalesOrder");
    expect(rows[0]).not.toHaveProperty("qtyOnPurchOrder");
  });

  it("keeps the ids the same from one run to the next", async () => {
    const second = await startHarness();
    try {
      const again = await new Client(second).all("customers");
      const first = await api.all("customers");
      expect(again.map((r) => r.id)).toEqual(first.map((r) => r.id));
      expect(second.companyId).toBe(h.companyId);
    } finally {
      await second.close();
    }
  });

  it("serves the open sales orders with lines whose open quantities can be summed", async () => {
    const orders = await api.all("salesOrders");
    const lines = await api.all("salesOrderLines");
    expect(orders.length).toBeGreaterThan(20);
    const ids = new Set(orders.map((o) => o.id));
    expect(lines.every((l) => ids.has(l.documentId))).toBe(true);
    const open = h.dataset.orders.filter(
      (o) =>
        o.header.navisionStatus !== null &&
        !["sample-invoiced", "sample-closed"].includes(o.sampleScreenState),
    );
    expect(orders).toHaveLength(open.length);
    const wanted = open.reduce(
      (sum, o) =>
        sum +
        o.lines.reduce(
          (s, l) => s + Number(l.quantity) - Number(l.quantityShipped),
          0,
        ),
      0,
    );
    const served = lines.reduce(
      (s, l) => s + Number(l.quantity) - Number(l.shippedQuantity),
      0,
    );
    expect(served).toBe(wanted);
    const first = open[0];
    expect(orders.find((o) => o.number === first?.header.no)).toMatchObject({
      externalDocumentNumber: first?.header.externalDocumentNo,
      customerNumber: first?.header.sellToCustomerNo,
    });
  });

  it("serves a document's lines under it, and none that belong to another", async () => {
    const orders = await api.all("salesOrders");
    const order = orders[0];
    const under = await api.all(
      `salesOrders(${String(order?.id)})/salesOrderLines`,
    );
    expect(under.length).toBeGreaterThan(0);
    expect(under.every((l) => l.documentId === order?.id)).toBe(true);
    const wrong = await api.get(
      `salesOrders(${String(order?.id)})/purchaseOrderLines`,
    );
    expect(wrong.status).toBe(404);
  });

  it("serves quotes, invoices and credit memos derived from the orders", async () => {
    const quotes = await api.all("salesQuotes");
    const invoices = await api.all("salesInvoices");
    const memos = await api.all("salesCreditMemos");
    expect(quotes.length).toBe(Math.ceil(h.dataset.orders.length / 3));
    const invoiced = h.dataset.orders.filter((o) =>
      o.documents.some((d) => d.type === "SALES_INVOICE" && d.number),
    );
    expect(invoices).toHaveLength(invoiced.length);
    expect(memos.length).toBeGreaterThan(0);
    const memo = memos[0];
    expect(invoices.some((i) => i.number === memo?.invoiceNumber)).toBe(true);
    expect(
      await api.all(
        `salesInvoices(${String(invoices[0]?.id)})/salesInvoiceLines`,
      ),
    ).not.toHaveLength(0);
    expect(await api.all("salesQuoteLines")).not.toHaveLength(0);
    expect(await api.all("salesCreditMemoLines")).toHaveLength(memos.length);
  });

  it("serves the open purchase orders, and the receipts and invoices of the received ones", async () => {
    const orders = await api.all("purchaseOrders");
    const receipts = await api.all("purchaseReceipts");
    const invoices = await api.all("purchaseInvoices");
    const open = h.dataset.purchaseOrders.filter((p) => p.status === "open");
    const received = h.dataset.purchaseOrders.filter(
      (p) => p.status === "received",
    );
    expect(orders.map((o) => o.number)).toEqual(open.map((p) => p.no));
    expect(receipts.map((r) => r.orderNumber)).toEqual(
      received.map((p) => p.no),
    );
    expect(invoices).toHaveLength(received.length);
    const lines = await api.all("purchaseOrderLines");
    const onOrder = lines.reduce(
      (s, l) => s + Number(l.quantity) - Number(l.receivedQuantity),
      0,
    );
    expect(onOrder).toBe(
      open.reduce(
        (s, p) =>
          s + p.lines.reduce((t, l) => t + Number(l.outstandingQuantity), 0),
        0,
      ),
    );
    expect(await api.all("purchaseReceiptLines")).not.toHaveLength(0);
    expect(await api.all("purchaseInvoiceLines")).not.toHaveLength(0);
  });

  it("serves the vendor bank accounts that are ours, obviously fake", async () => {
    const rows = await api.all("vendorBankAccounts");
    expect(rows).toHaveLength(h.dataset.vendorBankAccounts.length);
    expect(rows[0]).toMatchObject({
      vendorNumber: h.dataset.vendorBankAccounts[0]?.vendorNo,
      iban: h.dataset.vendorBankAccounts[0]?.iban,
    });
    expect(String(rows[0]?.name)).toContain("not a real bank");
    expect(String(rows[0]?.iban)).toMatch(/^ZZ/u);
  });

  it("serves customers and vendors as one list of business partners, with a type and a price level", async () => {
    const rows = await api.all("businessPartners");
    expect(rows).toHaveLength(
      h.dataset.customers.length + h.dataset.vendors.length,
    );
    expect(new Set(rows.map((r) => r.type))).toEqual(
      new Set(["Customer", "Vendor"]),
    );
    expect(
      rows.every(
        (r) => typeof r.priceLevel === "string" && r.priceLevel !== "",
      ),
    ).toBe(true);
  });

  it("serves the opening balances of the dataset", async () => {
    const rows = await api.all("openingBalances");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      receivablesLcy: Number(h.dataset.openingBalances.receivablesLcy),
      payablesLcy: Number(h.dataset.openingBalances.payablesLcy),
      stockValueLcy: Number(h.dataset.openingBalances.stockValueLcy),
    });
  });

  it("answers a missing record, a bad key and an unknown resource in API v2.0's error shape", async () => {
    const missing = await api.get(
      "customers(00000000-0000-4000-8000-000000000000)",
    );
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({
      error: { code: "Request_ResourceNotFound" },
    });
    expect((await api.get("customers(C-0001)")).status).toBe(404);
    expect((await api.get("priceLists")).status).toBe(404);
    expect((await api.get("constructor")).status).toBe(404);
    expect(
      (await api.get(`customers(${h.companyId})/constructor`)).status,
    ).toBe(404);
  });
});
