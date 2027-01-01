import { Inject, Injectable } from "@nestjs/common";
import {
  ITEM_AVAILABILITIES,
  ITEM_CATEGORY_CODES,
  addDecimal,
  compareDecimal,
  singaporeDate,
  type CustomerDetail,
  type AvailableStockResponse,
  type LastPricesResponse,
  type CustomerQuery,
  type CustomerRow,
  type ItemDetail,
  type ItemQuery,
  type ItemRow,
  type MaskedField,
  type MasterDataFilters,
  type Role,
  type VendorDetail,
  type VendorQuery,
  type VendorRow,
} from "@orderpilot/shared";
import { Clock } from "../../common/clock.js";
import { NotFoundError } from "../../common/domain-error.js";
import {
  ORDER_DIRECTORY,
  type OrderDirectory,
} from "../orders/domain/order-directory.js";
import type { OrderFacts } from "../orders/domain/order-facts.js";
import {
  inItsWorkflow,
  mayHaveWorkflow,
} from "../orders/domain/order-in-workflow.js";
import { SprDirectory } from "../sprs/directory/spr-directory.js";
import type { SprFacts } from "../sprs/domain/spr-facts.js";
import { WorkflowOrderStatusReader } from "../workflows/workflow-order-status-reader.js";
import { SAMPLE_RULES, mask } from "../governance/domain/masking.js";
import {
  byExpected,
  byLateness,
  byNeed,
  deliveryDaysOverdue,
} from "./domain/lateness.js";
import {
  MASTER_DATA_READER,
  type MasterDataItem,
  type MasterDataPurchaseOrder,
  type MasterDataReader,
  type MasterDataSalesOrder,
} from "./domain/master-data-reader.js";
import {
  toMasterDataSalesOrder,
  listedInMasterData,
} from "./domain/order-mapping.js";
import {
  customerSearchFields,
  found,
  itemSearchFields,
  vendorSearchFields,
} from "./domain/search.js";
import type { StockCover } from "./domain/stock-cover.js";
import { StockPosition, isOpenOrder } from "./domain/stock-position.js";
import { StockCoverLookup } from "./stock-cover-lookup.js";

export interface MasterDataPage<Row> {
  readonly items: readonly Row[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
}

interface Paging {
  readonly page: number;
  readonly pageSize: number;
  readonly direction?: "asc" | "desc" | undefined;
}

/** What a list is sorted by. Null is a row that has no such value. */
type SortValue = string | number | null;
type SortKey<Row> = (row: Row) => SortValue;

/** Rows without the value come last, whichever way the list is sorted. */
function compare(a: SortValue, b: SortValue, sign: 1 | -1): number {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  if (typeof a === "number" && typeof b === "number") return sign * (a - b);
  return sign * String(a).localeCompare(String(b), "en", { numeric: true });
}

function paged<Row extends { no: string }>(
  rows: readonly Row[],
  query: Paging,
  key: SortKey<Row> | undefined,
): MasterDataPage<Row> {
  const sign = query.direction === "desc" ? -1 : 1;
  const sorted = key
    ? [...rows].sort(
        (a, b) =>
          compare(key(a), key(b), sign) || a.no.localeCompare(b.no, "en"),
      )
    : rows;
  const start = (query.page - 1) * query.pageSize;
  return {
    items: sorted.slice(start, start + query.pageSize),
    page: query.page,
    pageSize: query.pageSize,
    total: rows.length,
  };
}

/** Short first, then low, then OK. */
const byAvailability = (row: Pick<ItemRow, "availability">): number =>
  ITEM_AVAILABILITIES.indexOf(row.availability);

/** An item on its way into the list: its row, and what the row does not say. */
interface ListedItem {
  readonly no: string;
  readonly item: MasterDataItem;
  readonly cover: StockCover;
  readonly row: ItemRow;
}

const ITEM_SORT: Record<NonNullable<ItemQuery["sort"]>, SortKey<ListedItem>> = {
  no: ({ row }) => row.no,
  description: ({ row }) => row.description,
  brand: ({ row }) => row.brand,
  inventory: ({ row }) => Number(row.inventory),
  qtyOnSalesOrder: ({ row }) => Number(row.qtyOnSalesOrder),
  qtyOnPurchOrder: ({ row }) => Number(row.qtyOnPurchOrder),
  availableStock: ({ row }) => Number(row.availableStock),
  availability: ({ row }) => byAvailability(row),
  // By the day, so that of two items with 0.4 months the sooner one is first.
  monthsOfCover: ({ cover }) => cover.daysLeft,
  unitPrice: ({ row }) => Number(row.unitPrice.value ?? 0),
};

const CUSTOMER_SORT: Record<
  NonNullable<CustomerQuery["sort"]>,
  SortKey<CustomerRow>
> = {
  no: (row) => row.no,
  name: (row) => row.name,
  openOrders: (row) => row.openOrders,
  overdueOrders: (row) => row.overdueOrders,
};

const VENDOR_SORT: Record<
  NonNullable<VendorQuery["sort"]>,
  SortKey<VendorRow>
> = {
  no: (row) => row.no,
  name: (row) => row.name,
  openPurchaseOrders: (row) => row.openPurchaseOrders,
  overduePurchaseOrders: (row) => row.overduePurchaseOrders,
  itemsSupplied: (row) => row.itemsSupplied,
  balanceLcy: (row) => Number(row.balanceLcy.value ?? 0),
};

const distinct = (values: readonly string[]): string[] =>
  [...new Set(values)].sort((a, b) => a.localeCompare(b, "en"));

const sum = (values: readonly string[]): string =>
  values.reduce((total, value) => addDecimal(total, value), "0.00");

const isOpenPurchase = (po: MasterDataPurchaseOrder): boolean =>
  po.status === "open";

/** The state of the purchase order an SPR became, or null before it is approved. */
function purchaseStatus(
  purchaseOrderNo: string | null,
  purchaseOrders: readonly MasterDataPurchaseOrder[],
): MasterDataPurchaseOrder["status"] | null {
  if (!purchaseOrderNo) return null;
  return purchaseOrders.find((po) => po.no === purchaseOrderNo)?.status ?? null;
}

/** The open lines holding an item, each with why it is short, if it is. */
function orderLinesOf(
  itemNo: string,
  orders: readonly MasterDataSalesOrder[],
  stock: StockPosition,
  sprs: readonly SprFacts[],
  purchaseOrders: readonly MasterDataPurchaseOrder[],
  customerName: (no: string) => string,
): ItemDetail["orderLines"] {
  return orders.flatMap((order) => {
    const line = order.lines.find(
      (candidate) =>
        candidate.no === itemNo && compareDecimal(candidate.qtyToShip, "0") > 0,
    );
    if (!line) return [];
    const shortfall =
      order.stockShortfall?.itemNo === itemNo ? order.stockShortfall : null;
    const spr = sprs.find((candidate) => candidate.orderNo === order.no);
    const heldOut = stock.isHeldOut(order);
    return [
      {
        orderNo: order.no,
        customerNo: order.customerNo,
        customerName: customerName(order.customerNo),
        orderDate: order.orderDate,
        shipmentDate: order.shipmentDate,
        status: order.status,
        quantity: line.qtyToShip,
        heldOut,
        shortfall: shortfall && {
          state: heldOut ? "waiting" : "covered",
          ordered: shortfall.ordered,
          availableStock: shortfall.availableStock,
          shortBy: shortfall.shortBy,
          sprRecordNo: spr?.recordNo ?? null,
          purchaseOrderNo: shortfall.coveredBy,
          purchaseOrderStatus: purchaseStatus(
            shortfall.coveredBy,
            purchaseOrders,
          ),
        },
        overdue: order.overdue,
      },
    ];
  });
}

/**
 * The master data pages: read-only, paged, filtered and sorted here, and
 * masked here, so a hidden value never reaches the page or the network tab.
 * Everything comes through `MasterDataReader`. Records are matched on their
 * numbers and never on their names.
 */
@Injectable()
export class MasterDataService {
  constructor(
    @Inject(MASTER_DATA_READER) private readonly reader: MasterDataReader,
    @Inject(ORDER_DIRECTORY) private readonly directory: OrderDirectory,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(WorkflowOrderStatusReader)
    private readonly workflow: WorkflowOrderStatusReader,
    @Inject(SprDirectory)
    private readonly sprs: Pick<SprDirectory, "list">,
    @Inject(StockCoverLookup) private readonly covers: StockCoverLookup,
  ) {}

  /** The day it is in Singapore, which is when a delivery turns late. */
  private today(): string {
    return singaporeDate(this.clock.now());
  }

  /**
   * Every order master data lists, sample or stored, through the one directory.
   * `MasterDataReader.salesOrders()` stays on the port for P-20, but nothing
   * here asks it, or a stored order would be missing from items and customers.
   */
  private async listedOrders(): Promise<readonly OrderFacts[]> {
    return (await this.directory.list()).filter(listedInMasterData);
  }

  /**
   * The orders for an item's band alone. Only a shortfall counts there, and an
   * order entered here brings none, so the workflow has nothing to add.
   */
  private async ordersForBands(): Promise<readonly MasterDataSalesOrder[]> {
    return (await this.listedOrders()).map(toMasterDataSalesOrder);
  }

  /**
   * The orders for a page that counts or lists the open ones. Only area 2's
   * workflow knows whether one entered here still has to ship (#773). When it
   * cannot be asked the page fails, because a count that includes cancelled
   * orders would look right.
   */
  private async ordersInTheirWorkflow(): Promise<
    readonly MasterDataSalesOrder[]
  > {
    const listed = await this.listedOrders();
    const standings = await this.workflow.standingOf(
      listed.filter(mayHaveWorkflow).map((facts) => facts.orderNo),
    );
    return listed.map((facts) =>
      toMasterDataSalesOrder(
        mayHaveWorkflow(facts)
          ? inItsWorkflow(facts, standings.get(facts.orderNo))
          : facts,
      ),
    );
  }

  private field(role: Role, field: string, value: string): MaskedField {
    return mask(SAMPLE_RULES, role, field, value);
  }

  private itemRow(
    item: MasterDataItem,
    orders: readonly MasterDataSalesOrder[],
    vendorName: string,
    cover: StockCover,
    role: Role,
  ): ItemRow {
    const stock = new StockPosition(item, orders);
    return {
      no: item.no,
      description: item.description,
      partNumber: item.partNumber,
      brand: item.brand,
      category: item.category,
      baseUnitOfMeasure: item.baseUnitOfMeasure,
      inventory: item.inventory,
      qtyOnSalesOrder: item.qtyOnSalesOrder,
      qtyOnPurchOrder: item.qtyOnPurchOrder,
      availableStock: stock.availableStock,
      availability: stock.availability,
      cover: cover.summary(),
      unitPrice: this.field(role, "item.unitPrice", item.unitPrice),
      vendorNo: item.vendorNo,
      vendorName,
    };
  }

  private async vendorNames(): Promise<ReadonlyMap<string, string>> {
    const vendors = await this.reader.vendors();
    return new Map(vendors.map((vendor) => [vendor.no, vendor.name]));
  }

  async listItems(
    query: ItemQuery,
    role: Role,
  ): Promise<MasterDataPage<ItemRow>> {
    const [items, orders, names] = await Promise.all([
      this.reader.items(),
      this.ordersForBands(),
      this.vendorNames(),
    ]);
    // Narrowed by months that nobody can read, "no results" would be untrue.
    const coverOf = await this.covers.forItems(
      items.map(({ no }) => no),
      { mustKnow: query.cover !== undefined },
    );
    const vendorOf = (item: MasterDataItem) => names.get(item.vendorNo) ?? "";
    const left = items
      .filter(
        (item) =>
          (!query.brand || item.brand === query.brand) &&
          (!query.category || item.category === query.category) &&
          (!query.vendor || item.vendorNo === query.vendor),
      )
      .map((item): ListedItem => {
        const cover = coverOf(item);
        const row = this.itemRow(item, orders, vendorOf(item), cover, role);
        return { no: item.no, item, cover, row };
      })
      .filter(
        ({ row, cover }) =>
          (!query.availability || row.availability === query.availability) &&
          (!query.cover || cover.band === query.cover),
      );
    const listed = found(left, query.search, ({ item }) =>
      itemSearchFields(item, vendorOf(item)),
    );
    // Sorting by a value the role cannot see would reveal the order of the
    // hidden prices, so that sort falls back to the default order.
    const hidden = this.field(role, "item.unitPrice", "").masked;
    const sort = query.sort === "unitPrice" && hidden ? undefined : query.sort;
    const page = paged(listed, query, sort && ITEM_SORT[sort]);
    return { ...page, items: page.items.map(({ row }) => row) };
  }

  /**
   * The available stock of the items asked for, from the formula an item's own
   * page uses: the item's figures alone, with no band, because a band needs
   * the orders and would disagree with the list. An unknown number is left out.
   */
  async availableStock(
    itemNos: readonly string[],
  ): Promise<AvailableStockResponse["data"]> {
    const wanted = new Set(itemNos);
    const items = await this.reader.items();
    return items
      .filter((item) => wanted.has(item.no))
      .map((item) => ({
        itemNo: item.no,
        availableStock: new StockPosition(item, []).availableStock,
        unit: item.baseUnitOfMeasure,
      }));
  }

  /**
   * What the customer last paid for each item asked for. An item they never
   * bought is left out, so the answer is never a price list. The price is the
   * item's Unit Price field for masking, so no new rule exists.
   */
  async lastPrices(
    customerNo: string,
    itemNos: readonly string[],
    role: Role,
  ): Promise<LastPricesResponse["data"]> {
    const customers = await this.reader.customers();
    if (!customers.some((customer) => customer.no === customerNo))
      throw new NotFoundError("Customer");
    // A repeated number would repeat its row: one row an item is the answer.
    const prices = await this.reader.lastAgreedPrices(customerNo, [
      ...new Set(itemNos),
    ]);
    return prices.map((row) => ({
      itemNo: row.itemNo,
      price: this.field(role, "item.unitPrice", row.price),
      agreedOn: row.agreedOn,
      documentNo: row.documentNo,
    }));
  }

  async item(no: string, role: Role): Promise<ItemDetail> {
    const [items, orders, purchaseOrders, sprs, names, customers, coverOf] =
      await Promise.all([
        this.reader.items(),
        this.ordersInTheirWorkflow(),
        this.reader.purchaseOrders(),
        this.sprs.list({ itemNo: no }),
        this.vendorNames(),
        this.reader.customers(),
        this.covers.forItems([no]),
      ]);
    const item = items.find((candidate) => candidate.no === no);
    if (!item) throw new NotFoundError("Item");
    const cover = coverOf(item);
    const customerNames = new Map(customers.map((c) => [c.no, c.name]));
    const orderLines = orderLinesOf(
      no,
      orders,
      new StockPosition(item, orders),
      sprs,
      purchaseOrders,
      (customerNo) => customerNames.get(customerNo) ?? "",
    ).sort(byNeed);
    const today = this.today();
    return {
      ...this.itemRow(
        item,
        orders,
        names.get(item.vendorNo) ?? "",
        cover,
        role,
      ),
      cover: cover.facts(),
      vendorItemNo: item.vendorItemNo,
      unitCost: this.field(role, "item.unitCost", item.unitCost),
      orderLines,
      salesOrderBreakdown: {
        heldOutCounted: this.reader.stockBasis === "all-open-lines",
        listed: sum(
          orderLines.filter((l) => !l.heldOut).map((l) => l.quantity),
        ),
        heldOut: sum(
          orderLines.filter((l) => l.heldOut).map((l) => l.quantity),
        ),
      },
      purchaseLines: purchaseOrders
        .filter(isOpenPurchase)
        .sort(byExpected)
        .flatMap((po) =>
          po.lines
            .filter((line) => line.no === no)
            .map((line) => ({
              purchaseOrderNo: po.no,
              orderDate: po.orderDate,
              expectedReceiptDate: po.expectedReceiptDate,
              daysOverdue: deliveryDaysOverdue(po, today),
              outstandingQuantity: line.outstandingQuantity,
              unitCost: this.field(role, "item.unitCost", line.unitCost),
              sprRecordNo: po.sprRecordNo,
            })),
        ),
      sprs: sprs
        // A draft that was given up asks for nothing of the item any more.
        .filter(({ state }) => state !== "void")
        .map((spr) => ({
          recordNo: spr.recordNo,
          navisionNo: spr.purchaseOrderNo,
          purchaseOrderStatus: purchaseStatus(
            spr.purchaseOrderNo,
            purchaseOrders,
          ),
          orderNo: spr.orderNo,
          state: spr.state,
          quantity: spr.quantity,
          needBy: spr.needBy,
          requestedBy: spr.requestedBy,
        })),
    };
  }

  async listCustomers(
    query: CustomerQuery,
  ): Promise<MasterDataPage<CustomerRow>> {
    const [customers, orders] = await Promise.all([
      this.reader.customers(),
      this.ordersInTheirWorkflow(),
    ]);
    const left = customers.filter(
      (customer) =>
        (!query.country || customer.countryRegionCode === query.country) &&
        (!query.paymentTerms ||
          customer.paymentTermsCode === query.paymentTerms),
    );
    const rows = found(left, query.search, customerSearchFields).map(
      (customer): CustomerRow => {
        const own = orders.filter((o) => o.customerNo === customer.no);
        return {
          no: customer.no,
          name: customer.name,
          countryRegionCode: customer.countryRegionCode,
          currencyCode: customer.currencyCode,
          paymentTermsCode: customer.paymentTermsCode,
          openOrders: own.filter(isOpenOrder).length,
          overdueOrders: own.filter((o) => o.overdue).length,
        };
      },
    );
    return paged(rows, query, query.sort && CUSTOMER_SORT[query.sort]);
  }

  async customer(no: string, role: Role): Promise<CustomerDetail> {
    const [customers, orders] = await Promise.all([
      this.reader.customers(),
      this.ordersInTheirWorkflow(),
    ]);
    const customer = customers.find((candidate) => candidate.no === no);
    if (!customer) throw new NotFoundError("Customer");
    const own = orders.filter((order) => order.customerNo === no);
    return {
      no: customer.no,
      name: customer.name,
      countryRegionCode: customer.countryRegionCode,
      currencyCode: customer.currencyCode,
      paymentTermsCode: customer.paymentTermsCode,
      addressLine1: customer.addressLine1,
      addressLine2: customer.addressLine2,
      city: customer.city,
      state: customer.state,
      postalCode: customer.postalCode,
      taxRegistrationNumber: customer.taxRegistrationNumber,
      creditLimitLcy: this.field(
        role,
        "customer.creditLimitLcy",
        customer.creditLimitLcy,
      ),
      balanceLcy: this.field(role, "customer.balanceLcy", customer.balanceLcy),
      // A late order may have shipped: its AWB is what is late.
      orders: own
        .filter((order) => isOpenOrder(order) || order.overdue)
        .map((order) => ({
          orderNo: order.no,
          externalDocumentNo: order.externalDocumentNo,
          orderDate: order.orderDate,
          shipmentDate: order.shipmentDate,
          status: order.status,
          amount: this.field(role, "item.unitPrice", order.total),
          overdue: order.overdue,
        }))
        .sort(byLateness),
    };
  }

  async listVendors(
    query: VendorQuery,
    role: Role,
  ): Promise<MasterDataPage<VendorRow>> {
    const [vendors, items, purchaseOrders] = await Promise.all([
      this.reader.vendors(),
      this.reader.items(),
      this.reader.purchaseOrders(),
    ]);
    const today = this.today();
    const rows = found(vendors, query.search, vendorSearchFields).map(
      (vendor): VendorRow => {
        const open = purchaseOrders.filter(
          (po) => isOpenPurchase(po) && po.buyFromVendorNo === vendor.no,
        );
        return {
          no: vendor.no,
          name: vendor.name,
          currencyCode: vendor.currencyCode,
          paymentTermsCode: vendor.paymentTermsCode,
          openPurchaseOrders: open.length,
          overduePurchaseOrders: open.filter(
            (po) => deliveryDaysOverdue(po, today) > 0,
          ).length,
          itemsSupplied: items.filter((i) => i.vendorNo === vendor.no).length,
          balanceLcy: this.field(role, "vendor.balanceLcy", vendor.balanceLcy),
        };
      },
    );
    // As with prices: a sort by a hidden balance would give its order away.
    const hidden = this.field(role, "vendor.balanceLcy", "").masked;
    const sort = query.sort === "balanceLcy" && hidden ? undefined : query.sort;
    return paged(rows, query, sort && VENDOR_SORT[sort]);
  }

  async vendor(no: string, role: Role): Promise<VendorDetail> {
    const [vendors, items, purchaseOrders, orders] = await Promise.all([
      this.reader.vendors(),
      this.reader.items(),
      this.reader.purchaseOrders(),
      this.ordersForBands(),
    ]);
    const vendor = vendors.find((candidate) => candidate.no === no);
    if (!vendor) throw new NotFoundError("Vendor");
    const accounts = await this.reader.vendorBankAccounts(no);
    const today = this.today();
    return {
      no: vendor.no,
      name: vendor.name,
      currencyCode: vendor.currencyCode,
      paymentTermsCode: vendor.paymentTermsCode,
      balanceLcy: this.field(role, "vendor.balanceLcy", vendor.balanceLcy),
      bankAccounts: accounts.map((account) => ({
        code: account.code,
        bankName: this.field(role, "vendor.bankName", account.name),
        bankAccountNo: this.field(
          role,
          "vendor.bankAccountNo",
          account.bankAccountNo,
        ),
        swiftCode: this.field(role, "vendor.swiftCode", account.swiftCode),
        iban: this.field(role, "vendor.iban", account.iban),
      })),
      openPurchaseOrders: purchaseOrders
        .filter((po) => isOpenPurchase(po) && po.buyFromVendorNo === no)
        .sort(byExpected)
        .map((po) => ({
          no: po.no,
          orderDate: po.orderDate,
          expectedReceiptDate: po.expectedReceiptDate,
          daysOverdue: deliveryDaysOverdue(po, today),
          lines: po.lines.length,
          outstandingQuantity: sum(
            po.lines.map((line) => line.outstandingQuantity),
          ),
          total: this.field(role, "item.unitCost", po.total),
          sprRecordNo: po.sprRecordNo,
        })),
      items: items
        .filter((item) => item.vendorNo === no)
        .map((item) => {
          const stock = new StockPosition(item, orders);
          return {
            no: item.no,
            description: item.description,
            vendorItemNo: item.vendorItemNo,
            availableStock: stock.availableStock,
            availability: stock.availability,
          };
        })
        .sort(
          (a, b) =>
            byAvailability(a) - byAvailability(b) ||
            a.no.localeCompare(b.no, "en"),
        ),
    };
  }

  async filters(): Promise<MasterDataFilters> {
    const [items, customers, vendors] = await Promise.all([
      this.reader.items(),
      this.reader.customers(),
      this.reader.vendors(),
    ]);
    return {
      brands: distinct(items.map((item) => item.brand)),
      categories: [...ITEM_CATEGORY_CODES],
      vendors: vendors.map((vendor) => ({ no: vendor.no, name: vendor.name })),
      countries: distinct(customers.map((c) => c.countryRegionCode)),
      paymentTerms: distinct(customers.map((c) => c.paymentTermsCode)),
    };
  }
}
