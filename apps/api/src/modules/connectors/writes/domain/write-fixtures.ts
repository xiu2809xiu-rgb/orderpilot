import type {
  CustomerCreate,
  PurchaseOrderCreate,
  PurchaseOrderReceive,
} from "./write-command.js";

export const customer: CustomerCreate = {
  operation: "customer.create",
  displayName: "Test Trading Pte Ltd",
  addressLine1: "1 Example Road",
  city: "Singapore",
  country: "SG",
  postalCode: "000000",
  paymentTermsCode: "30 DAYS",
  currencyCode: "USD",
};

export const order: PurchaseOrderCreate = {
  operation: "purchase-order.create",
  vendorNo: "V-0001",
  orderDate: "2026-12-01",
  lines: [
    { itemNo: "I-0001", quantity: "10", unitCost: "12.5" },
    { itemNo: "I-0002", quantity: "2.5" },
  ],
};

export const receive: PurchaseOrderReceive = {
  operation: "purchase-order.receive",
  purchaseOrderNo: "PO-0001",
  expected: {
    vendorNo: "V-0001",
    lines: [{ itemNo: "I-0001", quantity: "10", unitCost: "12.5" }],
  },
};
