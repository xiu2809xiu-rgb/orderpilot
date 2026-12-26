import type {
  Customer,
  Item,
  Vendor,
  VendorBankAccount,
} from "@orderpilot/synthetic-data";
import { idFor } from "./ids.js";
import type { Row } from "./odata.js";

/** Every answer carries this, so a screenshot of a response can never pass for the real thing. */
export const MOCK_LABEL = "Mock Business Central (Synthetic demo data)";

export const COMPANY_NAME = "SPECTRA-MOCK";
export const companyId = (): string => idFor("company", COMPANY_NAME);

export const stampOf = (asOf: string): string => `${asOf}T00:00:00.000Z`;

/** The first version of a row a client may change. A PATCH must quote it in `If-Match`. */
export const firstEtag = (): string => 'W/"1"';

/** `PO-0021` becomes `PR-0021`: the same running number, another type. */
export const withPrefix = (number: string, prefix: string): string =>
  `${prefix}-${number.slice(number.indexOf("-") + 1)}`;

const money = (value: string): number => Number(value);

/** "30 DAYS" is 30, and "PREPAID" is 0: the day a document falls due after its date. */
export function termDays(code: string): number {
  const days = Number.parseInt(code, 10);
  return Number.isNaN(days) ? 0 : days;
}

/**
 * The price level, a field of ours: API v2.0's customers carry a price group
 * code in the UI but price tables are out of scope here. It is read off the
 * credit limit, so it is as seeded as the rest. Vendors have one level.
 */
export function priceLevelOf(creditLimit: string): string {
  const limit = money(creditLimit);
  if (limit >= 200_000) return "TIER-A";
  return limit >= 100_000 ? "TIER-B" : "TIER-C";
}

export function customerRow(c: Customer, asOf: string): Row {
  return {
    "@odata.etag": firstEtag(),
    id: idFor("customer", c.no),
    number: c.no,
    displayName: c.name,
    type: "Company",
    addressLine1: c.addressLine1,
    addressLine2: c.addressLine2,
    city: c.city,
    state: c.state,
    country: c.countryRegionCode,
    postalCode: c.postalCode,
    phoneNumber: "",
    email: "",
    website: "",
    taxLiable: false,
    taxRegistrationNumber: c.taxRegistrationNumber,
    currencyId: idFor("currency", c.currencyCode),
    currencyCode: c.currencyCode,
    paymentTermsId: idFor("paymentTerms", c.paymentTermsCode),
    blocked: "",
    balance: money(c.balanceLcy),
    lastModifiedDateTime: stampOf(asOf),
    // Ours: not in API v2.0's customers (see docs/api/mock-systems.md).
    paymentTermsCode: c.paymentTermsCode,
    creditLimit: money(c.creditLimitLcy),
    customerPriceGroup: priceLevelOf(c.creditLimitLcy),
  };
}

export function vendorRow(v: Vendor, asOf: string): Row {
  return {
    "@odata.etag": firstEtag(),
    id: idFor("vendor", v.no),
    number: v.no,
    displayName: v.name,
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    country: "",
    postalCode: "",
    phoneNumber: "",
    email: "",
    website: "",
    taxRegistrationNumber: "",
    currencyId: idFor("currency", v.currencyCode),
    currencyCode: v.currencyCode,
    paymentTermsId: idFor("paymentTerms", v.paymentTermsCode),
    blocked: "",
    balance: money(v.balanceLcy),
    lastModifiedDateTime: stampOf(asOf),
    paymentTermsCode: v.paymentTermsCode,
  };
}

export function itemRow(i: Item, asOf: string): Row {
  return {
    id: idFor("item", i.no),
    number: i.no,
    displayName: i.description,
    type: "Inventory",
    itemCategoryCode: i.category,
    blocked: false,
    gtin: "",
    inventory: money(i.inventory),
    unitPrice: money(i.unitPrice),
    priceIncludesTax: false,
    unitCost: money(i.unitCost),
    taxGroupCode: "",
    baseUnitOfMeasure: { code: i.baseUnitOfMeasure, displayName: "Pieces" },
    lastModifiedDateTime: stampOf(asOf),
    // Ours: custom fields a real connection would add in an extension.
    brand: i.brand,
    partNumber: i.partNumber,
    vendorNumber: i.vendorNo,
    vendorItemNumber: i.vendorItemNo,
  };
}

/** Ours, not API v2.0's: `bankAccounts` there is the company's own. Obviously fake, as the data makes them. */
export function bankRow(b: VendorBankAccount, asOf: string): Row {
  return {
    id: idFor("vendorBankAccount", `${b.vendorNo}/${b.code}`),
    vendorId: idFor("vendor", b.vendorNo),
    vendorNumber: b.vendorNo,
    code: b.code,
    name: b.name,
    bankAccountNumber: b.bankAccountNo,
    swiftCode: b.swiftCode,
    iban: b.iban,
    lastModifiedDateTime: stampOf(asOf),
  };
}
