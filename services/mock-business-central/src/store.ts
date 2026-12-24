import type { SyntheticDataset } from "@orderpilot/synthetic-data";
import { ApiError, badRequest, notFound } from "./errors.js";
import { idFor } from "./ids.js";
import type { Row } from "./odata.js";
import {
  bankRow,
  COMPANY_NAME,
  companyId,
  customerRow,
  itemRow,
  priceLevelOf,
  stampOf,
  vendorRow,
} from "./records-master.js";
import {
  buildPurchase,
  postedDocuments,
  purchaseLine,
  purchaseOrderHeader,
  roundMoney,
  totalsOf,
} from "./records-purchase.js";
import { buildSales } from "./records-sales.js";

/** A line collection and the header collection it hangs from. */
export const LINE_PARENTS = {
  salesQuoteLines: "salesQuotes",
  salesOrderLines: "salesOrders",
  salesInvoiceLines: "salesInvoices",
  salesCreditMemoLines: "salesCreditMemos",
  purchaseOrderLines: "purchaseOrders",
  purchaseInvoiceLines: "purchaseInvoices",
  purchaseReceiptLines: "purchaseReceipts",
} as const;

export const COLLECTIONS = [
  "customers",
  "vendors",
  "items",
  "vendorBankAccounts",
  "businessPartners",
  "openingBalances",
  "salesQuotes",
  "salesOrders",
  "salesInvoices",
  "salesCreditMemos",
  "purchaseOrders",
  "purchaseInvoices",
  "purchaseReceipts",
  ...(Object.keys(LINE_PARENTS) as (keyof typeof LINE_PARENTS)[]),
] as const;

export type CollectionName = (typeof COLLECTIONS)[number];

export const isCollection = (name: string): name is CollectionName =>
  (COLLECTIONS as readonly string[]).includes(name);

export const isLineCollection = (
  name: string,
): name is keyof typeof LINE_PARENTS => Object.hasOwn(LINE_PARENTS, name);

const str = (row: Row, key: string): string => {
  const value = row[key];
  return typeof value === "string" ? value : "";
};
const num = (row: Row, key: string): number => {
  const value = row[key];
  return typeof value === "number" ? value : 0;
};

/**
 * The mock's whole world, in memory for one run: built once from the
 * synthetic dataset, changed only by the write paths API v2.0 has (customers,
 * vendors, purchase orders and their lines, and `receiveAndInvoice`). A restart
 * puts everything back as seeded.
 */
export class MockStore {
  readonly asOf: string;
  private readonly tables = new Map<string, Row[]>();
  private readonly counters = new Map<string, number>();
  private readonly dataset: SyntheticDataset;

  constructor(dataset: SyntheticDataset) {
    this.dataset = dataset;
    this.asOf = dataset.asOf;
    const sales = buildSales(dataset.orders, dataset.customers, dataset.asOf);
    const purchase = buildPurchase(
      dataset.purchaseOrders,
      dataset.vendors,
      dataset.asOf,
    );
    const own: Record<string, Row[]> = {
      customers: dataset.customers.map((c) => customerRow(c, dataset.asOf)),
      vendors: dataset.vendors.map((v) => vendorRow(v, dataset.asOf)),
      items: dataset.items.map((i) => itemRow(i, dataset.asOf)),
      vendorBankAccounts: dataset.vendorBankAccounts.map((b) =>
        bankRow(b, dataset.asOf),
      ),
      ...sales,
      ...purchase,
    };
    for (const [name, rows] of Object.entries(own)) this.tables.set(name, rows);
  }

  company(): Row {
    return {
      id: companyId(),
      systemVersion: "Mock 1.0",
      name: COMPANY_NAME,
      displayName: "Spectra Innovations (Mock)",
      businessProfileId: idFor("businessProfile", COMPANY_NAME),
      systemCreatedAt: stampOf(this.asOf),
      systemModifiedAt: stampOf(this.asOf),
    };
  }

  private table(name: string): Row[] {
    let rows = this.tables.get(name);
    if (!rows) {
      rows = [];
      this.tables.set(name, rows);
    }
    return rows;
  }

  /** Ours: customers and vendors in one list, each with a type and a price level. */
  private partners(): Row[] {
    const make = (row: Row, type: string, level: string): Row => ({
      id: idFor("businessPartner", str(row, "number")),
      number: row.number,
      displayName: row.displayName,
      type,
      countryRegionCode: row.country,
      currencyCode: row.currencyCode,
      paymentTermsCode: row.paymentTermsCode,
      priceLevel: level,
      balance: row.balance,
      blocked: row.blocked,
    });
    return [
      ...this.table("customers").map((c) =>
        make(c, "Customer", priceLevelOf(String(num(c, "creditLimit")))),
      ),
      ...this.table("vendors").map((v) => make(v, "Vendor", "VENDOR-STANDARD")),
    ];
  }

  /** Ours: where the books began, which the mock grows from. */
  private openings(): Row[] {
    const o = this.dataset.openingBalances;
    return [
      {
        id: idFor("openingBalance", this.asOf),
        asOfDate: this.asOf,
        receivablesLcy: Number(o.receivablesLcy),
        payablesLcy: Number(o.payablesLcy),
        stockValueLcy: Number(o.stockValueLcy),
      },
    ];
  }

  rows(name: CollectionName): readonly Row[] {
    if (name === "businessPartners") return this.partners();
    if (name === "openingBalances") return this.openings();
    return this.table(name);
  }

  find(name: CollectionName, id: string): Row {
    const row = this.rows(name).find((candidate) => candidate.id === id);
    if (!row) throw notFound(`The ${name} record ${id} does not exist.`);
    return row;
  }

  lines(name: keyof typeof LINE_PARENTS, documentId: string): readonly Row[] {
    this.find(LINE_PARENTS[name], documentId);
    return this.table(name).filter((line) => line.documentId === documentId);
  }

  /** A line under its own document: a line of another document is not found. */
  line(name: keyof typeof LINE_PARENTS, documentId: string, id: string): Row {
    const line = this.lines(name, documentId).find((row) => row.id === id);
    if (!line) throw notFound(`The ${name} record ${id} does not exist.`);
    return line;
  }

  // ---- Writes: customers and vendors ---------------------------------------

  /**
   * Numbers count up from a counter kept here, never from the rows left on the
   * list: an order that was received leaves the list, and its number and id
   * must not come back. The order numbers on posted receipts count too.
   */
  private nextNumber(table: string, prefix: string): string {
    const digitsOf = (text: string): number => {
      const digits = Number(text.slice(prefix.length + 1));
      return Number.isNaN(digits) ? 0 : digits;
    };
    const posted =
      table === "purchaseOrders"
        ? this.table("purchaseReceipts").map((r) =>
            digitsOf(str(r, "orderNumber")),
          )
        : [];
    const highest = Math.max(
      this.counters.get(table) ?? 0,
      ...this.table(table).map((row) => digitsOf(str(row, "number"))),
      ...posted,
    );
    this.counters.set(table, highest + 1);
    return `${prefix}-${String(highest + 1).padStart(4, "0")}`;
  }

  private bump(row: Row): void {
    const version =
      Number(/\d+/u.exec(str(row, "@odata.etag"))?.[0] ?? "0") + 1;
    row["@odata.etag"] = `W/"${String(version)}"`;
    row.lastModifiedDateTime = stampOf(this.asOf);
  }

  /** A change must quote the etag it read (or `*`), so a lost update is a 409, as it is in Business Central. */
  private checkEtag(row: Row, ifMatch: string | undefined): void {
    if (ifMatch === undefined || ifMatch === "") {
      throw badRequest(
        "The If-Match header is required to change a record. Send its @odata.etag, or *.",
      );
    }
    if (ifMatch !== "*" && ifMatch !== row["@odata.etag"]) {
      throw new ApiError(
        409,
        "Request_EntityChanged",
        "The record was changed by another request. Read it again and retry.",
      );
    }
  }

  createPartner(
    kind: "customers" | "vendors",
    input: Record<string, unknown>,
  ): Row {
    const prefix = kind === "customers" ? "C" : "V";
    const number =
      typeof input.number === "string"
        ? input.number
        : this.nextNumber(kind, prefix);
    if (this.table(kind).some((row) => row.number === number)) {
      throw badRequest(`The number ${number} is already used.`);
    }
    const terms =
      typeof input.paymentTermsCode === "string"
        ? input.paymentTermsCode
        : "30 DAYS";
    const base =
      kind === "customers"
        ? customerRow(
            {
              no: number,
              name: "",
              countryRegionCode: "SG",
              currencyCode: "USD",
              paymentTermsCode: terms,
              addressLine1: "",
              addressLine2: "",
              city: "",
              state: "",
              postalCode: "",
              taxRegistrationNumber: "",
              creditLimitLcy: "0.00",
              balanceLcy: "0.00",
            },
            this.asOf,
          )
        : vendorRow(
            {
              no: number,
              name: "",
              currencyCode: "USD",
              paymentTermsCode: terms,
              balanceLcy: "0.00",
              leadTimeDays: 0,
            },
            this.asOf,
          );
    const row: Row = {
      ...base,
      ...input,
      number,
      paymentTermsId: idFor("paymentTerms", terms),
      paymentTermsCode: terms,
    };
    this.table(kind).push(row);
    return row;
  }

  patchRow(
    table: "customers" | "vendors" | "purchaseOrders",
    id: string,
    ifMatch: string | undefined,
    changes: Record<string, unknown>,
  ): Row {
    const row = this.find(table, id);
    this.checkEtag(row, ifMatch);
    Object.assign(row, changes);
    if (typeof changes.paymentTermsCode === "string") {
      row.paymentTermsId = idFor("paymentTerms", changes.paymentTermsCode);
    }
    this.bump(row);
    return row;
  }

  // ---- Writes: purchase orders ---------------------------------------------

  createPurchaseOrder(input: {
    vendorNumber?: string | undefined;
    vendorId?: string | undefined;
    orderDate?: string | undefined;
    expectedReceiptDate?: string | undefined;
  }): Row {
    const vendor = this.table("vendors").find((v) =>
      input.vendorNumber !== undefined
        ? v.number === input.vendorNumber
        : v.id === input.vendorId,
    );
    if (!vendor) throw badRequest("The vendor does not exist.");
    if (vendor.blocked !== "")
      throw badRequest(`The vendor ${str(vendor, "number")} is blocked.`);
    const number = this.nextNumber("purchaseOrders", "PO");
    const orderDate = input.orderDate ?? this.asOf;
    const row = purchaseOrderHeader(
      {
        no: number,
        orderDate,
        expectedReceiptDate: input.expectedReceiptDate ?? orderDate,
        currencyCode: "USD",
      },
      { no: str(vendor, "number"), name: str(vendor, "displayName") },
      [],
      this.asOf,
    );
    this.table("purchaseOrders").push(row);
    return row;
  }

  private editable(orderId: string): Row {
    return this.find("purchaseOrders", orderId);
  }

  private reprice(order: Row): void {
    const amounts = this.table("purchaseOrderLines")
      .filter((l) => l.documentId === order.id)
      .map((l) => num(l, "netAmount"));
    Object.assign(order, totalsOf(amounts));
    this.bump(order);
  }

  createPurchaseLine(
    orderId: string,
    input: {
      lineObjectNumber?: string | undefined;
      itemId?: string | undefined;
      description?: string | undefined;
      quantity: number;
      directUnitCost?: number | undefined;
      expectedReceiptDate?: string | undefined;
    },
  ): Row {
    const order = this.editable(orderId);
    const item = this.table("items").find((i) =>
      input.lineObjectNumber !== undefined
        ? i.number === input.lineObjectNumber
        : i.id === input.itemId,
    );
    if (!item) throw badRequest("The item does not exist.");
    if (item.blocked === true)
      throw badRequest(`The item ${str(item, "number")} is blocked.`);
    const existing = this.table("purchaseOrderLines").filter(
      (l) => l.documentId === orderId,
    );
    const at = existing.reduce(
      (top, l) => Math.max(top, num(l, "sequence") / 10000),
      0,
    );
    const line = {
      ...purchaseLine(
        "purchaseOrder",
        order,
        {
          no: str(item, "number"),
          description: input.description ?? str(item, "displayName"),
          quantity: String(input.quantity),
          unitCost: String(input.directUnitCost ?? num(item, "unitCost")),
        },
        at,
        { received: 0, invoiced: 0 },
      ),
      "@odata.etag": 'W/"1"',
      expectedReceiptDate:
        input.expectedReceiptDate ?? str(order, "expectedReceiptDate"),
    };
    this.table("purchaseOrderLines").push(line);
    this.reprice(order);
    return line;
  }

  /** A line's amounts follow its quantity and cost, and so do the order's totals. */
  patchPurchaseLine(
    orderId: string | null,
    id: string,
    ifMatch: string | undefined,
    changes: {
      quantity?: number | undefined;
      directUnitCost?: number | undefined;
      description?: string | undefined;
      expectedReceiptDate?: string | undefined;
    },
  ): Row {
    const line =
      orderId === null
        ? this.find("purchaseOrderLines", id)
        : this.line("purchaseOrderLines", orderId, id);
    this.checkEtag(line, ifMatch);
    if (
      changes.quantity !== undefined &&
      changes.quantity < num(line, "receivedQuantity")
    ) {
      throw badRequest(
        "The quantity cannot be less than what has been received.",
      );
    }
    for (const [key, value] of Object.entries(changes)) {
      line[key] = value;
    }
    const net = roundMoney(num(line, "quantity") * num(line, "directUnitCost"));
    line.netAmount = net;
    line.netAmountIncludingTax = net;
    this.bump(line);
    this.reprice(this.editable(str(line, "documentId")));
    return line;
  }

  /**
   * The one receiving action of API v2.0's purchase orders: posts the receipt
   * and the invoice, takes the order off the list, and moves the books on: the
   * items' inventory goes up and the vendor's balance with it.
   */
  receiveAndInvoice(orderId: string): void {
    const order = this.editable(orderId);
    const lines = this.table("purchaseOrderLines").filter(
      (l) => l.documentId === orderId,
    );
    if (lines.length === 0)
      throw badRequest("The order has no lines to receive.");
    const vendor = this.find("vendors", str(order, "vendorId"));
    const posted = postedDocuments(
      {
        no: str(order, "number"),
        currencyCode: str(order, "currencyCode"),
        vendorNo: str(order, "vendorNumber"),
        vendorName: str(order, "vendorName"),
        paymentTermsCode: str(vendor, "paymentTermsCode"),
        postingDate: this.asOf,
        lines: lines.map((l) => ({
          no: str(l, "lineObjectNumber"),
          description: str(l, "description"),
          quantity: String(num(l, "quantity") - num(l, "receivedQuantity")),
          unitCost: String(num(l, "directUnitCost")),
        })),
      },
      this.asOf,
    );
    for (const line of lines) {
      const item = this.table("items").find((i) => i.id === line.itemId);
      if (item)
        item.inventory =
          num(item, "inventory") +
          num(line, "quantity") -
          num(line, "receivedQuantity");
    }
    // The invoice posts only what was not received yet, so the balance takes its total.
    vendor.balance = roundMoney(
      num(vendor, "balance") + num(posted.invoice, "totalAmountIncludingTax"),
    );
    this.table("purchaseReceipts").push(posted.receipt);
    this.table("purchaseReceiptLines").push(...posted.receiptLines);
    this.table("purchaseInvoices").push(posted.invoice);
    this.table("purchaseInvoiceLines").push(...posted.invoiceLines);
    this.tables.set(
      "purchaseOrders",
      this.table("purchaseOrders").filter((o) => o.id !== orderId),
    );
    this.tables.set(
      "purchaseOrderLines",
      this.table("purchaseOrderLines").filter((l) => l.documentId !== orderId),
    );
  }
}
