// The records master data reads, in Business Central's field names. They belong to
// this port, not to any one source: the mock maps the synthetic set to them,
// and P-20's connector maps Business Central's OData responses the same way.
import type { ItemCategoryCode } from "@orderpilot/shared";
import type { StockBasis } from "../../connectors/domain/system-connector.js";

/** An item card, with its stock figures. */
export interface MasterDataItem {
  readonly no: string;
  readonly description: string;
  readonly partNumber: string;
  readonly brand: string;
  readonly category: ItemCategoryCode;
  readonly baseUnitOfMeasure: string;
  readonly unitPrice: string;
  readonly unitCost: string;
  readonly inventory: string;
  readonly qtyOnSalesOrder: string;
  readonly qtyOnPurchOrder: string;
  readonly vendorNo: string;
  readonly vendorItemNo: string;
}

/** An item card without its stock figures: what a line's words and price come from. */
export type MasterDataItemCard = Omit<
  MasterDataItem,
  "inventory" | "qtyOnSalesOrder" | "qtyOnPurchOrder"
>;

/** The stock of one item, apart from its card. */
export interface MasterDataStockLevel {
  readonly itemNo: string;
  readonly inventory: string;
  readonly qtyOnSalesOrder: string;
  readonly qtyOnPurchOrder: string;
}

export interface MasterDataCustomer {
  readonly no: string;
  readonly name: string;
  readonly countryRegionCode: string;
  readonly currencyCode: string;
  readonly paymentTermsCode: string;
  readonly addressLine1: string;
  readonly addressLine2: string;
  readonly city: string;
  readonly state: string;
  readonly postalCode: string;
  readonly taxRegistrationNumber: string;
  readonly creditLimitLcy: string;
  readonly balanceLcy: string;
}

export interface MasterDataVendor {
  readonly no: string;
  readonly name: string;
  readonly currencyCode: string;
  readonly paymentTermsCode: string;
  readonly balanceLcy: string;
}

/** A vendor bank account. Every field but the code is masked by role. */
export interface MasterDataBankAccount {
  readonly code: string;
  readonly name: string;
  readonly bankAccountNo: string;
  readonly swiftCode: string;
  readonly iban: string;
}

export interface MasterDataPurchaseOrder {
  readonly no: string;
  readonly buyFromVendorNo: string;
  readonly orderDate: string;
  readonly expectedReceiptDate: string;
  readonly status: "open" | "received";
  readonly sprRecordNo: string | null;
  readonly lines: readonly {
    readonly no: string;
    /** What is still to arrive. Qty. on Purch. Order is the sum of these. */
    readonly outstandingQuantity: string;
    readonly unitCost: string;
  }[];
  readonly total: string;
}

/** A sales order as master data needs it: enough to reach it from an item or a customer. */
export interface MasterDataSalesOrder {
  readonly no: string;
  readonly customerNo: string;
  readonly externalDocumentNo: string;
  readonly orderDate: string;
  readonly shipmentDate: string | null;
  readonly status: string;
  readonly total: string;
  readonly lines: readonly {
    readonly no: string;
    readonly qtyToShip: string;
  }[];
  /** Set when a line wanted more than the item had. */
  readonly stockShortfall: {
    readonly itemNo: string;
    readonly ordered: string;
    readonly availableStock: string;
    readonly shortBy: string;
    /**
     * The purchase order an approved SPR raised for the rest, or null while
     * the SPR waits. Until then the line is held out of Qty. on Sales Order.
     */
    readonly coveredBy: string | null;
  } | null;
  /** What is late and since when, as the tracker counts it. */
  readonly overdue: {
    readonly daysOverdue: number;
    readonly what: string;
    readonly dueDate: string;
  } | null;
}

/** The price a customer last paid for an item, and the document it was on. */
export interface MasterDataLastPrice {
  readonly itemNo: string;
  readonly price: string;
  readonly agreedOn: string;
  readonly documentNo: string;
}

/** What one item sold, for the months that were asked for. */
export interface MasterDataItemSales {
  readonly itemNo: string;
  /** The units of each of those months, in the order asked. 0 for a month without a sale. */
  readonly units: readonly string[];
  /** The month of its first sale, as `2026-11`, as far back as the source goes. Null when it never sold. */
  readonly firstSoldIn: string | null;
}

/**
 * Where master data comes from. The service and the controller depend on this
 * alone, so P-20's connector replaces the one class behind it.
 */
export interface MasterDataReader {
  /** What Qty. on Sales Order counts in this source: the item page words its labels from it. */
  readonly stockBasis: StockBasis;
  items(): Promise<readonly MasterDataItem[]>;
  /** Cards only, so a source that joins stock to them need not read it. */
  itemCards(): Promise<readonly MasterDataItemCard[]>;
  /**
   * The stock of just these items, in the order they first appear. An item
   * that is not there is absent. A source may read it without the rest.
   */
  stockLevelsOf(
    itemNos: readonly string[],
  ): Promise<readonly MasterDataStockLevel[]>;
  customers(): Promise<readonly MasterDataCustomer[]>;
  vendors(): Promise<readonly MasterDataVendor[]>;
  vendorBankAccounts(
    vendorNo: string,
  ): Promise<readonly MasterDataBankAccount[]>;
  salesOrders(): Promise<readonly MasterDataSalesOrder[]>;
  purchaseOrders(): Promise<readonly MasterDataPurchaseOrder[]>;
  /** Items the customer never bought are left out. */
  lastAgreedPrices(
    customerNo: string,
    itemNos: readonly string[],
  ): Promise<readonly MasterDataLastPrice[]>;
  /**
   * What these items sold in each of these months (`2026-11`). An item whose
   * sales the source does not hold is absent, which is not the same as 0. It
   * rejects when it does not hold one of the months.
   */
  itemSales(
    itemNos: readonly string[],
    months: readonly string[],
  ): Promise<readonly MasterDataItemSales[]>;
}

/** The injection token for the reader. */
export const MASTER_DATA_READER = Symbol("MASTER_DATA_READER");
