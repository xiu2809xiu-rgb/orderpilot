import { z } from "zod";

// Each schema is strict on purpose: a key nobody named is refused, so a bank
// field (`iban`, `bankAccountNo`, `swiftCode`) can never ride along in a command.
// A bank detail is never writable through a connector.

/** A vendor, item or order number: capitals, digits and hyphens, up to 20 characters. */
const code = z.string().regex(/^[A-Z0-9][A-Z0-9-]{0,19}$/u);

const text = (max: number) => z.string().max(max);

/**
 * Decimal text, so no float is hashed or shown. At most four decimals, which is
 * what the app reads (`DECIMAL_PATTERN`): an order line with five would make
 * the next stock read fail for every item.
 */
const decimalText = z.string().regex(/^(?:0|[1-9]\d{0,8})(?:\.\d{1,4})?$/u);
const quantityText = decimalText.refine(
  (value) => Number(value) > 0,
  "must be more than zero",
);

const isoDate = z.iso.date();

const customerFields = {
  displayName: text(100).min(1),
  addressLine1: text(100).optional(),
  addressLine2: text(50).optional(),
  city: text(30).optional(),
  state: text(30).optional(),
  country: z.string().regex(/^[A-Z]{2}$/u),
  postalCode: text(20).optional(),
  taxRegistrationNumber: text(20).optional(),
  paymentTermsCode: text(10).optional(),
  // The mock accepts USD only, and prices here are USD.
  currencyCode: z.literal("USD").optional(),
};

export const customerCreateSchema = z.strictObject({
  operation: z.literal("customer.create"),
  ...customerFields,
});

export const MOST_ORDER_LINES = 50;

export const purchaseLineSchema = z.strictObject({
  itemNo: code,
  quantity: quantityText,
  unitCost: decimalText.optional(),
});

export const purchaseOrderCreateSchema = z.strictObject({
  operation: z.literal("purchase-order.create"),
  vendorNo: code,
  orderDate: isoDate.optional(),
  expectedReceiptDate: isoDate.optional(),
  lines: z.array(purchaseLineSchema).min(1).max(MOST_ORDER_LINES),
});

/**
 * What the person who proposes the receipt read before proposing: what is still
 * to come on each line, and its unit cost, because the receipt raises the
 * vendor's balance by both. It is part of the hash and of the preview, so the
 * approver sees the vendor and the lines and not only a number, and the adapter
 * refuses to receive an order that no longer matches what was approved.
 */
export const expectedReceiptSchema = z.strictObject({
  vendorNo: code,
  lines: z
    .array(
      z.strictObject({
        itemNo: code,
        quantity: quantityText,
        unitCost: decimalText,
      }),
    )
    .min(1)
    .max(MOST_ORDER_LINES),
});

export const purchaseOrderReceiveSchema = z.strictObject({
  operation: z.literal("purchase-order.receive"),
  purchaseOrderNo: code,
  expected: expectedReceiptSchema,
});

export const writeCommandSchema = z.discriminatedUnion("operation", [
  customerCreateSchema,
  purchaseOrderCreateSchema,
  purchaseOrderReceiveSchema,
]);

export type CustomerCreate = z.infer<typeof customerCreateSchema>;
export type PurchaseOrderCreate = z.infer<typeof purchaseOrderCreateSchema>;
export type PurchaseOrderReceive = z.infer<typeof purchaseOrderReceiveSchema>;
export type WriteCommand = z.infer<typeof writeCommandSchema>;
export type WriteOperation = WriteCommand["operation"];
