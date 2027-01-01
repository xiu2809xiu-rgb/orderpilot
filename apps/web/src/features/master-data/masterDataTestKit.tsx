import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { vi } from "vitest";
import i18n from "@/i18n";
import type {
  MasterDataCustomer200,
  MasterDataFilters200,
  MasterDataItem200,
  MasterDataItems200,
  MasterDataVendor200,
} from "@/lib/api/generated/model";
import type {
  CustomerDetail,
  ItemDetail,
  Role,
  VendorDetail,
} from "@orderpilot/shared";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import CustomerDetailPage from "./CustomerDetailPage";
import CustomersPage from "./CustomersPage";
import ItemDetailPage from "./ItemDetailPage";
import ItemsPage from "./ItemsPage";
import VendorDetailPage from "./VendorDetailPage";
import VendorsPage from "./VendorsPage";

export const shown = (field: string, value: string) => ({
  field,
  classification: "confidential" as const,
  masked: false,
  value,
  reason: null,
});

export const hidden = (
  field: string,
  reason: "price" | "bankDetails" | "role",
) => ({
  field,
  classification: "restricted" as const,
  masked: true,
  value: null,
  reason,
});

/** An item of which 120 are on hand and 300 were sold in the last three full months. */
export const coverOf = (
  patch: Partial<ItemDetail["cover"]> = {},
): ItemDetail["cover"] => ({
  state: "lasts",
  monthsOfCover: "1.2",
  sold3m: "300.00",
  runRate3m: "100.0",
  runsOutOn: "2026-12-08",
  firstSoldIn: null,
  ...patch,
});

export const row = (no: string, availability: "short" | "low" | "ok") => ({
  no,
  description: `Synthetic switch ${no}`,
  partNumber: `PN-${no}`,
  brand: "Synthetic Brand",
  category: "NETWORKING" as const,
  baseUnitOfMeasure: "PCS",
  inventory: "120",
  qtyOnSalesOrder: "80",
  qtyOnPurchOrder: "6",
  availableStock: "46",
  availability,
  cover: { state: "lasts" as const, monthsOfCover: "1.2" },
  unitPrice: shown("item.unitPrice", "250.00"),
  vendorNo: "V-0001",
  vendorName: "Synthetic Vendor One",
});

export const itemList = (
  rows: MasterDataItems200["data"],
): MasterDataItems200 => ({
  data: rows,
  meta: { page: 1, pageSize: 25, total: rows.length, mock: true },
});

export const filters: MasterDataFilters200 = {
  data: {
    brands: ["Synthetic Brand"],
    categories: [
      "COMPONENTS",
      "PERIPHERALS",
      "PCS",
      "ENTERPRISE",
      "SECURITY",
      "NETWORKING",
    ],
    vendors: [{ no: "V-0001", name: "Synthetic Vendor One" }],
    countries: ["IN"],
    paymentTerms: ["PREPAID"],
  },
  meta: { mock: true },
};

export const shortItem = {
  data: {
    ...row("I-0004", "short"),
    inventory: "70",
    qtyOnSalesOrder: "30",
    cover: coverOf({ monthsOfCover: "0.7", runsOutOn: "2026-11-23" }),
    vendorItemNo: "VN-77",
    unitCost: hidden("item.unitCost", "price"),
    orderLines: [
      {
        orderNo: "SO-0012",
        customerNo: "C-0003",
        customerName: "Synthetic Traders",
        orderDate: "2026-10-20",
        shipmentDate: null,
        status: "Waiting for SPR",
        quantity: "146",
        heldOut: true,
        shortfall: {
          state: "waiting" as const,
          ordered: "146",
          availableStock: "46",
          shortBy: "100",
          sprRecordNo: "SPR-0009",
          purchaseOrderNo: null,
          purchaseOrderStatus: null,
        },
        overdue: null,
      },
      {
        orderNo: "SO-0013",
        customerNo: "C-0004",
        customerName: "Synthetic Systems",
        orderDate: "2026-10-22",
        shipmentDate: null,
        status: "Packing",
        quantity: "30",
        heldOut: false,
        shortfall: null,
        overdue: null,
      },
    ],
    salesOrderBreakdown: {
      listed: "30",
      heldOut: "146",
      heldOutCounted: false,
    },
    purchaseLines: [],
    sprs: [],
  },
  meta: { mock: true },
} as MasterDataItem200;

/** The item above with some of it changed. */
export const itemRecord = (
  patch: Partial<ItemDetail> = {},
): MasterDataItem200 => ({
  ...shortItem,
  data: { ...shortItem.data, ...patch },
});

/** A delivery of an item on its way, and on time. */
export const purchaseLine = (
  patch: Partial<ItemDetail["purchaseLines"][number]> = {},
): ItemDetail["purchaseLines"][number] => ({
  purchaseOrderNo: "PO-0041",
  orderDate: "2026-10-20",
  expectedReceiptDate: "2026-11-24",
  daysOverdue: 0,
  outstandingQuantity: "300",
  unitCost: shown("item.unitCost", "12.00"),
  sprRecordNo: null,
  ...patch,
});

/** An order of a customer that is on time. */
export const customerOrder = (
  orderNo: string,
  patch: Partial<CustomerDetail["orders"][number]> = {},
): CustomerDetail["orders"][number] => ({
  orderNo,
  externalDocumentNo: `CPO-${orderNo}`,
  orderDate: "2026-11-02",
  shipmentDate: "2026-11-30",
  status: "Packing",
  amount: shown("order.amount", "5000.00"),
  overdue: null,
  ...patch,
});

/** A customer with one late order, one to ship, and part of its credit used. */
export const customerRecord = (
  patch: Partial<CustomerDetail> = {},
): MasterDataCustomer200 => ({
  data: {
    no: "C-0003",
    name: "Synthetic Traders",
    countryRegionCode: "IN",
    currencyCode: "USD",
    paymentTermsCode: "30% DEPOSIT",
    addressLine1: "12 Synthetic Road",
    addressLine2: "Unit 3A",
    city: "Mumbai",
    state: "Maharashtra",
    postalCode: "400001",
    taxRegistrationNumber: "INZZ00000000001",
    creditLimitLcy: shown("customer.creditLimitLcy", "108000.00"),
    balanceLcy: shown("customer.balanceLcy", "34107.09"),
    orders: [
      customerOrder("SO-0024", {
        overdue: {
          daysOverdue: 11,
          what: "Bill of lading",
          dueDate: "2026-10-22",
        },
      }),
      customerOrder("SO-0031"),
    ],
    ...patch,
  },
  meta: { mock: true },
});

/** An open purchase order that is on time. */
export const purchaseOrder = (
  no: string,
  patch: Partial<VendorDetail["openPurchaseOrders"][number]> = {},
): VendorDetail["openPurchaseOrders"][number] => ({
  no,
  orderDate: "2026-11-02",
  expectedReceiptDate: "2026-11-20",
  daysOverdue: 0,
  lines: 1,
  outstandingQuantity: "120",
  total: shown("purchaseOrder.total", "2400.00"),
  sprRecordNo: null,
  ...patch,
});

/** A vendor with nothing on order, no bank account and no items. */
export const vendorRecord = (
  patch: Partial<VendorDetail> = {},
): MasterDataVendor200 => ({
  data: {
    no: "V-0001",
    name: "Synthetic Vendor One",
    currencyCode: "USD",
    paymentTermsCode: "30 DAYS",
    balanceLcy: shown("vendor.balanceLcy", "1200.00"),
    bankAccounts: [],
    openPurchaseOrders: [],
    items: [],
    ...patch,
  },
  meta: { mock: true },
});

/** Answers a phone's width to the pages that ask for it. Undone by `vi.unstubAllGlobals`. */
export function onAPhone() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(max-width: 767px)",
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

/** Stands in for the order form, and says how it was asked for. */
function OrderForm() {
  const { pathname, search } = useLocation();
  return <p>{`Order form at ${pathname}${search}`}</p>;
}

export function renderAt(path: string, role: Role = "SUPPORT") {
  useSessionStore.getState().setSession(sessionFor(role));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/master-data/items" element={<ItemsPage />} />
          <Route path="/master-data/customers" element={<CustomersPage />} />
          <Route path="/master-data/vendors" element={<VendorsPage />} />
          <Route path="/master-data/items/:no" element={<ItemDetailPage />} />
          <Route
            path="/master-data/vendors/:no"
            element={<VendorDetailPage />}
          />
          <Route
            path="/master-data/customers/:no"
            element={<CustomerDetailPage />}
          />
          <Route path="/orders/new" element={<OrderForm />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

export const load = () =>
  i18n.loadNamespaces(["master-data", "common", "components", "list-page"]);
