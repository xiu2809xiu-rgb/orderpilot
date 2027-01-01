// The contract of the master data pages: items, customers and vendors as
// Business Central holds them. Read-only: Business Central stays the system of record. Field
// names follow Business Central's, and every record is matched on its number, never on
// its name.

import { z } from "zod";
import { mockEnvelope, mockPageEnvelope } from "./checks.js";
import { maskedFieldSchema } from "./governance/masking.js";
import { decimalStringSchema } from "./money.js";
import { sprStateSchema } from "./sprs.js";
import {
  stockCoverBandSchema,
  stockCoverSchema,
  stockCoverSummarySchema,
} from "./stock-cover.js";

/** A number in the path or a filter: `I-0001`, `C-0001`, `V-0001`. */
export const navisionNoSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9-]{1,20}$/);

export const ITEM_CATEGORY_CODES = [
  "COMPONENTS",
  "PERIPHERALS",
  "PCS",
  "ENTERPRISE",
  "SECURITY",
  "NETWORKING",
] as const;
export type ItemCategoryCode = (typeof ITEM_CATEGORY_CODES)[number];

/**
 * Where an item stands. `short`: an open order needs more than the available
 * stock. `low`: available stock is under a small threshold. `ok`: neither.
 */
export const ITEM_AVAILABILITIES = ["short", "low", "ok"] as const;
export const itemAvailabilitySchema = z.enum(ITEM_AVAILABILITIES);
export type ItemAvailability = z.infer<typeof itemAvailabilitySchema>;

/**
 * Under this much available stock an item counts as low. A sample for the
 * demo until Spectra confirms the rule. It lives here so that the API, which
 * applies it, and the web app, which words it, cannot drift apart.
 */
export const LOW_STOCK_THRESHOLD = 25;

const direction = z.enum(["asc", "desc"]).optional();
const page = z.coerce.number().int().min(1).default(1);
/** The most rows one page of a master data list holds. */
export const MASTER_DATA_MAX_PAGE_SIZE = 200;

const pageSize = z.coerce
  .number()
  .int()
  .min(1)
  .max(MASTER_DATA_MAX_PAGE_SIZE)
  .default(25);
const search = z.string().trim().max(100).optional();

/** What is late on an order and since when, as the tracker counts it. */
export const masterDataOverdueSchema = z.object({
  daysOverdue: z.int().min(1),
  /** The document or the piece of work that is late: "AWB", "Payment". */
  what: z.string().min(1),
  dueDate: z.string().min(1),
});
export type MasterDataOverdue = z.infer<typeof masterDataOverdueSchema>;

/** Days past the day the goods were expected. 0 while a delivery is not late. */
const deliveryDaysOverdue = z.int().min(0);
const filterText = z.string().trim().min(1).max(60).optional();

// ---- Items ------------------------------------------------------------------

export const ITEM_SORT_COLUMNS = [
  "no",
  "description",
  "brand",
  "inventory",
  "qtyOnSalesOrder",
  "qtyOnPurchOrder",
  "availableStock",
  // Ascending is short, then low, then OK.
  "availability",
  // Ascending is what runs out first. An item without a figure is last either way.
  "monthsOfCover",
  "unitPrice",
] as const;

export const itemQuerySchema = z.object({
  page,
  pageSize,
  search,
  brand: filterText,
  category: z.enum(ITEM_CATEGORY_CODES).optional(),
  vendor: navisionNoSchema.optional(),
  availability: itemAvailabilitySchema.optional(),
  /** How long the stock lasts, by the months that the list shows. */
  cover: stockCoverBandSchema.optional(),
  sort: z.enum(ITEM_SORT_COLUMNS).optional(),
  direction,
});
export type ItemQuery = z.infer<typeof itemQuerySchema>;

export const itemRowSchema = z.object({
  no: z.string().min(1),
  description: z.string().min(1),
  partNumber: z.string().min(1),
  brand: z.string().min(1),
  category: z.enum(ITEM_CATEGORY_CODES),
  baseUnitOfMeasure: z.string().min(1),
  inventory: decimalStringSchema,
  qtyOnSalesOrder: decimalStringSchema,
  qtyOnPurchOrder: decimalStringSchema,
  /** Inventory minus Qty. on Sales Order plus Qty. on Purch. Order. */
  availableStock: decimalStringSchema,
  availability: itemAvailabilitySchema,
  /** How long the stock on hand lasts (ADR 0138). */
  cover: stockCoverSummarySchema,
  /** The selling price. Masked for roles that do not quote it. */
  unitPrice: maskedFieldSchema,
  vendorNo: z.string().min(1),
  vendorName: z.string().min(1),
});
export type ItemRow = z.infer<typeof itemRowSchema>;

export const PURCHASE_ORDER_STATES = ["open", "received"] as const;
const purchaseOrderState = z.enum(PURCHASE_ORDER_STATES);

/** Why a line asks for more than the item could cover. */
export const lineShortfallSchema = z.object({
  /**
   * `waiting`: the SPR is not approved yet, so the line is held out of Qty.
   * on Sales Order. `covered`: an approved SPR's purchase order brings the
   * rest, and the line counts as demand like any other.
   */
  state: z.enum(["waiting", "covered"]),
  ordered: decimalStringSchema,
  availableStock: decimalStringSchema,
  shortBy: decimalStringSchema,
  sprRecordNo: z.string().nullable(),
  purchaseOrderNo: z.string().nullable(),
  /** Whether that purchase order is still on its way or has arrived. */
  purchaseOrderStatus: purchaseOrderState.nullable(),
});
export type LineShortfall = z.infer<typeof lineShortfallSchema>;

export const itemOrderLineSchema = z.object({
  orderNo: z.string().min(1),
  customerNo: z.string().min(1),
  customerName: z.string().min(1),
  orderDate: z.string().min(1),
  shipmentDate: z.string().nullable(),
  status: z.string().min(1),
  /** What is left to ship on this order's line for the item. */
  quantity: decimalStringSchema,
  /** A short line whose SPR waits: not counted in Qty. on Sales Order, as the demand under review. */
  heldOut: z.boolean(),
  shortfall: lineShortfallSchema.nullable(),
  overdue: masterDataOverdueSchema.nullable(),
});

export const itemPurchaseLineSchema = z.object({
  purchaseOrderNo: z.string().min(1),
  orderDate: z.string().min(1),
  expectedReceiptDate: z.string().min(1),
  daysOverdue: deliveryDaysOverdue,
  /** What is still to arrive. These add up to Qty. on Purch. Order. */
  outstandingQuantity: decimalStringSchema,
  unitCost: maskedFieldSchema,
  sprRecordNo: z.string().nullable(),
});

export const itemSprSchema = z.object({
  recordNo: z.string().min(1),
  navisionNo: z.string().nullable(),
  /** The state of that purchase order: a received one is no longer open. */
  purchaseOrderStatus: purchaseOrderState.nullable(),
  /** The order that it covers. Null for one raised from stock, which covers none. */
  orderNo: z.string().min(1).nullable(),
  /** Where it stands, in the words of the SPR list. */
  state: sprStateSchema,
  quantity: decimalStringSchema,
  /** Null while a draft has no day yet. */
  needBy: z.string().min(1).nullable(),
  /** Who asked for it. Null while it is a draft or only suggested. */
  requestedBy: z.string().min(1).nullable(),
});

export const itemDetailSchema = itemRowSchema.extend({
  /** The same figure as in the list, with the day and what it stands on. */
  cover: stockCoverSchema,
  vendorItemNo: z.string().min(1),
  /** Masked for roles that do not work with cost. */
  unitCost: maskedFieldSchema,
  /** The orders the item is short for first, then the late ones, then by shipment date. */
  orderLines: z.array(itemOrderLineSchema),
  /**
   * What the open lines above ask for: `heldOut` is the held-out ones, and
   * `listed` all the others. For the orders that Business Central has,
   * `listed` is Qty. on Sales Order, or `listed` plus `heldOut` is when
   * `heldOutCounted` is true, because that source counts every open line. An
   * order entered in OrderPilot is in `listed` too, and not in that figure.
   */
  salesOrderBreakdown: z.object({
    listed: decimalStringSchema,
    heldOut: decimalStringSchema,
    heldOutCounted: z.boolean(),
  }),
  /** The delivery expected first is first, so a late one leads. */
  purchaseLines: z.array(itemPurchaseLineSchema),
  sprs: z.array(itemSprSchema),
});
export type ItemDetail = z.infer<typeof itemDetailSchema>;

// ---- Customers --------------------------------------------------------------

export const CUSTOMER_SORT_COLUMNS = [
  "no",
  "name",
  "openOrders",
  "overdueOrders",
] as const;

export const customerQuerySchema = z.object({
  page,
  pageSize,
  search,
  country: filterText,
  paymentTerms: filterText,
  sort: z.enum(CUSTOMER_SORT_COLUMNS).optional(),
  direction,
});
export type CustomerQuery = z.infer<typeof customerQuerySchema>;

export const customerRowSchema = z.object({
  no: z.string().min(1),
  name: z.string().min(1),
  countryRegionCode: z.string().min(1),
  currencyCode: z.string().min(1),
  paymentTermsCode: z.string().min(1),
  openOrders: z.int().min(0),
  overdueOrders: z.int().min(0),
});
export type CustomerRow = z.infer<typeof customerRowSchema>;

export const customerOrderSchema = z.object({
  orderNo: z.string().min(1),
  externalDocumentNo: z.string().min(1),
  orderDate: z.string().min(1),
  shipmentDate: z.string().nullable(),
  status: z.string().min(1),
  /** Masked with the selling price: a total gives the prices away. */
  amount: maskedFieldSchema,
  overdue: masterDataOverdueSchema.nullable(),
});

export const customerDetailSchema = customerRowSchema
  .omit({ openOrders: true, overdueOrders: true })
  .extend({
    /** Business Central's address and tax fields. Made up, and obviously fake. */
    addressLine1: z.string().min(1),
    addressLine2: z.string(),
    city: z.string().min(1),
    state: z.string(),
    postalCode: z.string().min(1),
    taxRegistrationNumber: z.string().min(1),
    /** Masked, with the balance, for roles that never price anything. */
    creditLimitLcy: maskedFieldSchema,
    balanceLcy: maskedFieldSchema,
    /**
     * Every order with goods still to ship, and every late one. The latest
     * comes first, then by shipment date.
     */
    orders: z.array(customerOrderSchema),
  });
export type CustomerDetail = z.infer<typeof customerDetailSchema>;

// ---- Vendors ----------------------------------------------------------------

export const VENDOR_SORT_COLUMNS = [
  "no",
  "name",
  "openPurchaseOrders",
  "overduePurchaseOrders",
  "itemsSupplied",
  "balanceLcy",
] as const;

export const vendorQuerySchema = z.object({
  page,
  pageSize,
  search,
  sort: z.enum(VENDOR_SORT_COLUMNS).optional(),
  direction,
});
export type VendorQuery = z.infer<typeof vendorQuerySchema>;

export const vendorRowSchema = z.object({
  no: z.string().min(1),
  name: z.string().min(1),
  currencyCode: z.string().min(1),
  paymentTermsCode: z.string().min(1),
  openPurchaseOrders: z.int().min(0),
  /** The open ones whose goods were expected before today. */
  overduePurchaseOrders: z.int().min(0),
  itemsSupplied: z.int().min(0),
  /** Masked for roles that never price anything. */
  balanceLcy: maskedFieldSchema,
});
export type VendorRow = z.infer<typeof vendorRowSchema>;

/** Every part of an account that could move money is masked on its own. */
export const vendorBankAccountSchema = z.object({
  code: z.string().min(1),
  bankName: maskedFieldSchema,
  bankAccountNo: maskedFieldSchema,
  swiftCode: maskedFieldSchema,
  iban: maskedFieldSchema,
});

export const vendorPurchaseOrderSchema = z.object({
  no: z.string().min(1),
  orderDate: z.string().min(1),
  expectedReceiptDate: z.string().min(1),
  daysOverdue: deliveryDaysOverdue,
  lines: z.int().min(1),
  outstandingQuantity: decimalStringSchema,
  /** Masked with the item cost: a total gives the costs away. */
  total: maskedFieldSchema,
  sprRecordNo: z.string().nullable(),
});

export const vendorItemSchema = z.object({
  no: z.string().min(1),
  description: z.string().min(1),
  vendorItemNo: z.string().min(1),
  availableStock: decimalStringSchema,
  availability: itemAvailabilitySchema,
});

export const vendorDetailSchema = vendorRowSchema
  .omit({
    openPurchaseOrders: true,
    overduePurchaseOrders: true,
    itemsSupplied: true,
  })
  .extend({
    bankAccounts: z.array(vendorBankAccountSchema),
    /** The delivery expected first is first, so a late one leads. */
    openPurchaseOrders: z.array(vendorPurchaseOrderSchema),
    /** The short ones first, then the low ones, then by number. */
    items: z.array(vendorItemSchema),
  });
export type VendorDetail = z.infer<typeof vendorDetailSchema>;

// ---- What the filters can offer ---------------------------------------------

export const masterDataFiltersSchema = z.object({
  brands: z.array(z.string()),
  categories: z.array(z.enum(ITEM_CATEGORY_CODES)),
  vendors: z.array(z.object({ no: z.string(), name: z.string() })),
  countries: z.array(z.string()),
  paymentTerms: z.array(z.string()),
});
export type MasterDataFilters = z.infer<typeof masterDataFiltersSchema>;

export const itemListSchema = mockPageEnvelope(itemRowSchema);
export const itemResponseSchema = mockEnvelope(itemDetailSchema);
export const customerListSchema = mockPageEnvelope(customerRowSchema);
export const customerResponseSchema = mockEnvelope(customerDetailSchema);
export const vendorListSchema = mockPageEnvelope(vendorRowSchema);
export const vendorResponseSchema = mockEnvelope(vendorDetailSchema);
export const masterDataFiltersResponseSchema = mockEnvelope(
  masterDataFiltersSchema,
);

// ---- Available stock for many items at once -------------------------------------

/** One request for every line of an order, from the same formula as an item. */
export const AVAILABLE_STOCK_MAX_ITEMS = 200;

export const availableStockQuerySchema = z.object({
  /** Business Central numbers, separated by commas, at most one order's worth. */
  itemNos: z
    .string()
    .regex(/^[A-Za-z0-9-]{1,20}(,[A-Za-z0-9-]{1,20})*$/)
    .refine((value) => value.split(",").length <= AVAILABLE_STOCK_MAX_ITEMS, {
      error: `Ask for at most ${String(AVAILABLE_STOCK_MAX_ITEMS)} items at once`,
    }),
});
export type AvailableStockQuery = z.infer<typeof availableStockQuerySchema>;

export const availableStockResponseSchema = mockEnvelope(
  z.array(
    z.object({
      itemNo: z.string().min(1),
      availableStock: decimalStringSchema,
      unit: z.string().min(1),
    }),
  ),
);
export type AvailableStockResponse = z.infer<
  typeof availableStockResponseSchema
>;

// ---- A customer's last agreed prices ------------------------------------------

export const lastPricesQuerySchema = availableStockQuerySchema;
export type LastPricesQuery = z.infer<typeof lastPricesQuerySchema>;

/**
 * The price one customer last paid for one item, as context for whoever fills
 * in an order line. It is never a price list: an item the customer never
 * bought has no row. The price is masked like an item's Unit Price.
 */
export const lastPriceRowSchema = z.object({
  itemNo: z.string().min(1),
  price: maskedFieldSchema,
  agreedOn: z.string().min(1),
  documentNo: z.string().min(1),
});
export type LastPriceRow = z.infer<typeof lastPriceRowSchema>;

export const lastPricesResponseSchema = mockEnvelope(
  z.array(lastPriceRowSchema),
);
export type LastPricesResponse = z.infer<typeof lastPricesResponseSchema>;
