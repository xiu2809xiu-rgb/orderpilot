import { describe, expect, it } from "vitest";
import type {
  MasterDataCustomer,
  MasterDataItem,
  MasterDataReader,
} from "./domain/master-data-reader.js";
import { PoMasterLists } from "./po-master-lists.js";

const customer = {
  no: "C-0001",
  name: "Synthetic Co",
  countryRegionCode: "SG",
  currencyCode: "USD",
  paymentTermsCode: "30D",
  addressLine1: "1 Fake Road",
  addressLine2: "",
  city: "Singapore",
  state: "",
  postalCode: "000000",
  taxRegistrationNumber: "TAX-FAKE-1",
  creditLimitLcy: "50000.00",
  balanceLcy: "1200.00",
} as unknown as MasterDataCustomer;

const item = {
  no: "I-0001",
  description: "Item",
  partNumber: "PN-1",
  brand: "Brand",
  category: "ACCESSORIES",
  baseUnitOfMeasure: "PCS",
  unitPrice: "10.00",
  unitCost: "6.00",
  inventory: "4",
  qtyOnSalesOrder: "1",
  qtyOnPurchOrder: "2",
  vendorNo: "V-0001",
  vendorItemNo: "V-1",
} as unknown as MasterDataItem;

const lists = new PoMasterLists({
  customers: () => Promise.resolve([customer]),
  itemCards: () => Promise.resolve([item]),
} as unknown as MasterDataReader);

describe("PoMasterLists", () => {
  it("gives a customer's number and name and nothing else", async () => {
    expect(await lists.customers()).toEqual([
      { no: "C-0001", name: "Synthetic Co" },
    ]);
  });

  it("gives an item's identifiers and description and nothing else", async () => {
    const [only] = await lists.items();
    expect(only).toEqual({
      no: "I-0001",
      partNumber: "PN-1",
      vendorItemNo: "V-1",
      description: "Item",
    });
    expect(Object.keys(only ?? {}).sort()).toEqual([
      "description",
      "no",
      "partNumber",
      "vendorItemNo",
    ]);
  });
});
