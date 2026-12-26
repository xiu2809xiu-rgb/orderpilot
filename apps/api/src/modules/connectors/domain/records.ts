import { ITEM_CATEGORY_CODES } from "@orderpilot/shared";
import { z } from "zod";

/*
 * The records a connector hands the app, in Business Central's field names.
 * They are minimised on purpose: a connector returns these keys and no others
 * (an email, a phone number or an id never crosses). Every amount and quantity
 * is a decimal string, as master data shows them ("12.50", "350").
 */

/** An item card, without its stock figures: those are their own kind. */
export const itemCardSchema = z.strictObject({
  no: z.string(),
  description: z.string(),
  partNumber: z.string(),
  brand: z.string(),
  category: z.enum(ITEM_CATEGORY_CODES),
  baseUnitOfMeasure: z.string(),
  unitPrice: z.string(),
  unitCost: z.string(),
  vendorNo: z.string(),
  vendorItemNo: z.string(),
});

export const customerRecordSchema = z.strictObject({
  no: z.string(),
  name: z.string(),
  countryRegionCode: z.string(),
  currencyCode: z.string(),
  paymentTermsCode: z.string(),
  addressLine1: z.string(),
  addressLine2: z.string(),
  city: z.string(),
  state: z.string(),
  postalCode: z.string(),
  taxRegistrationNumber: z.string(),
  creditLimitLcy: z.string(),
  balanceLcy: z.string(),
});

export const vendorRecordSchema = z.strictObject({
  no: z.string(),
  name: z.string(),
  currencyCode: z.string(),
  paymentTermsCode: z.string(),
  balanceLcy: z.string(),
});

/** A vendor bank account. Every field but the code is masked by role. */
export const vendorBankAccountRecordSchema = z.strictObject({
  code: z.string(),
  name: z.string(),
  bankAccountNo: z.string(),
  swiftCode: z.string(),
  iban: z.string(),
});

/**
 * The stock of one item. In Business Central stock is derived (a flowfield
 * over ledger and document lines), not a field of the card, so it is its own
 * kind: cards change rarely and stock changes every minute.
 */
export const stockLevelRecordSchema = z.strictObject({
  itemNo: z.string(),
  inventory: z.string(),
  qtyOnSalesOrder: z.string(),
  qtyOnPurchOrder: z.string(),
});

export type ItemCard = Readonly<z.infer<typeof itemCardSchema>>;
export type CustomerRecord = Readonly<z.infer<typeof customerRecordSchema>>;
export type VendorRecord = Readonly<z.infer<typeof vendorRecordSchema>>;
export type VendorBankAccountRecord = Readonly<
  z.infer<typeof vendorBankAccountRecordSchema>
>;
export type StockLevelRecord = Readonly<z.infer<typeof stockLevelRecordSchema>>;

/** The record each kind returns. */
export interface RecordMap {
  readonly items: ItemCard;
  readonly customers: CustomerRecord;
  readonly vendors: VendorRecord;
  readonly vendorBankAccounts: VendorBankAccountRecord;
  readonly stockLevels: StockLevelRecord;
}
