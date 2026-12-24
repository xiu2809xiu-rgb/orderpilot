import { ITEM_CATEGORY_CODES } from "@orderpilot/shared";
import { z } from "zod";
import { moneyText, quantityText } from "../domain/decimal-text.js";
import type {
  CustomerRecord,
  ItemCard,
  StockLevelRecord,
  VendorBankAccountRecord,
  VendorRecord,
} from "../domain/records.js";

/*
 * An anti-corruption layer: what Business Central sends is parsed by a wire
 * schema that lists exactly the fields we use, so an email, a phone number or
 * an id is dropped at the door and cannot reach a record. The mappers are
 * pure, field by field, and say which Business Central name feeds which
 * record key.
 */

/** A custom field our extension adds, or a standard one: required, so a tenant that lacks it fails loudly. */
const text = z.string();

export const itemWireSchema = z.object({
  number: text,
  displayName: text,
  itemCategoryCode: z.enum(ITEM_CATEGORY_CODES),
  baseUnitOfMeasure: z.object({ code: text }),
  unitPrice: z.number(),
  unitCost: z.number(),
  inventory: z.number(),
  partNumber: text,
  brand: text,
  vendorNumber: text,
  vendorItemNumber: text,
});
export type ItemWire = z.infer<typeof itemWireSchema>;

/**
 * `paymentTermsCode` and `creditLimit` are not in API v2.0's customers, so a
 * real tenant needs our extension for them. They are required here: a quiet
 * "0" or a blank would hide a set-up question from Finance (T-2).
 */
export const customerWireSchema = z.object({
  number: text,
  displayName: text,
  country: text,
  currencyCode: text,
  paymentTermsCode: text,
  addressLine1: text,
  addressLine2: text,
  city: text,
  state: text,
  postalCode: text,
  taxRegistrationNumber: text,
  creditLimit: z.number(),
  balance: z.number(),
});
export type CustomerWire = z.infer<typeof customerWireSchema>;

export const vendorWireSchema = z.object({
  number: text,
  displayName: text,
  currencyCode: text,
  paymentTermsCode: text,
  balance: z.number(),
});
export type VendorWire = z.infer<typeof vendorWireSchema>;

export const bankAccountWireSchema = z.object({
  code: text,
  name: text,
  bankAccountNumber: text,
  swiftCode: text,
  iban: text,
});
export type BankAccountWire = z.infer<typeof bankAccountWireSchema>;

export const companyWireSchema = z.object({ id: text, name: text });

export const salesOrderWireSchema = z.object({ id: text, status: text });

export const salesLineWireSchema = z.object({
  documentId: text,
  lineType: text,
  lineObjectNumber: text,
  quantity: z.number(),
  shippedQuantity: z.number(),
});
export type SalesLineWire = z.infer<typeof salesLineWireSchema>;

export const purchaseLineWireSchema = z.object({
  lineType: text,
  lineObjectNumber: text,
  quantity: z.number(),
  receivedQuantity: z.number(),
});
export type PurchaseLineWire = z.infer<typeof purchaseLineWireSchema>;

export const itemCardOf = (row: ItemWire): ItemCard => ({
  no: row.number,
  description: row.displayName,
  partNumber: row.partNumber,
  brand: row.brand,
  category: row.itemCategoryCode,
  baseUnitOfMeasure: row.baseUnitOfMeasure.code,
  unitPrice: moneyText(row.unitPrice),
  unitCost: moneyText(row.unitCost),
  vendorNo: row.vendorNumber,
  vendorItemNo: row.vendorItemNumber,
});

export const customerOf = (row: CustomerWire): CustomerRecord => ({
  no: row.number,
  name: row.displayName,
  countryRegionCode: row.country,
  // Blank stays blank: a default of USD would invent a currency for a customer.
  currencyCode: row.currencyCode,
  paymentTermsCode: row.paymentTermsCode,
  addressLine1: row.addressLine1,
  addressLine2: row.addressLine2,
  city: row.city,
  state: row.state,
  postalCode: row.postalCode,
  taxRegistrationNumber: row.taxRegistrationNumber,
  creditLimitLcy: moneyText(row.creditLimit),
  balanceLcy: moneyText(row.balance),
});

export const vendorOf = (row: VendorWire): VendorRecord => ({
  no: row.number,
  name: row.displayName,
  currencyCode: row.currencyCode,
  paymentTermsCode: row.paymentTermsCode,
  balanceLcy: moneyText(row.balance),
});

export const bankAccountOf = (
  row: BankAccountWire,
): VendorBankAccountRecord => ({
  code: row.code,
  name: row.name,
  bankAccountNo: row.bankAccountNumber,
  swiftCode: row.swiftCode,
  iban: row.iban,
});

export const stockOf = (
  itemNo: string,
  inventory: number,
  qtyOnSalesOrder: string,
  qtyOnPurchOrder: string,
): StockLevelRecord => ({
  itemNo,
  inventory: quantityText(inventory),
  qtyOnSalesOrder,
  qtyOnPurchOrder,
});
