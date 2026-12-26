import { z } from "zod";

// Every body is parsed with a strict schema: a field the mock does not know is
// a 400, never dropped, so a client that sends a typo finds out at once.

const text = (max: number) => z.string().max(max);
const date = z.iso.date();

const partnerFields = {
  displayName: text(100).min(1),
  addressLine1: text(100),
  addressLine2: text(50),
  city: text(30),
  state: text(30),
  country: z.string().regex(/^[A-Z]{2}$/u, "must be a two-letter country code"),
  postalCode: text(20),
  phoneNumber: text(30),
  email: text(80),
  website: text(80),
  taxRegistrationNumber: text(20),
  currencyCode: z.literal("USD"),
  paymentTermsCode: text(10),
};
const numberField = z
  .string()
  .regex(/^[A-Z]{1,3}-\d{1,8}$/u, "must look like C-0001");

export const customerCreateSchema = z
  .strictObject({
    ...partnerFields,
    number: numberField.optional(),
    type: z.enum(["Company", "Person"]).optional(),
    blocked: z.enum(["", "Ship", "Invoice", "All"]).optional(),
  })
  .partial()
  .required({ displayName: true });

export const customerPatchSchema = z
  .strictObject({
    ...partnerFields,
    type: z.enum(["Company", "Person"]),
    blocked: z.enum(["", "Ship", "Invoice", "All"]),
  })
  .partial();

export const vendorCreateSchema = z
  .strictObject({
    ...partnerFields,
    number: numberField.optional(),
    blocked: z.enum(["", "Payment", "All"]).optional(),
  })
  .partial()
  .required({ displayName: true });

export const vendorPatchSchema = z
  .strictObject({
    ...partnerFields,
    blocked: z.enum(["", "Payment", "All"]),
  })
  .partial();

export const purchaseOrderCreateSchema = z
  .strictObject({
    vendorNumber: numberField.optional(),
    vendorId: z.uuid().optional(),
    orderDate: date.optional(),
    expectedReceiptDate: date.optional(),
    currencyCode: z.literal("USD").optional(),
  })
  .refine(
    (body) => body.vendorNumber !== undefined || body.vendorId !== undefined,
    {
      error: "vendorNumber or vendorId is required",
    },
  );

export const purchaseOrderPatchSchema = z
  .strictObject({ orderDate: date, expectedReceiptDate: date })
  .partial();

const quantity = z.number().positive().max(1_000_000);
const unitCost = z.number().min(0).max(10_000_000);

export const purchaseLineCreateSchema = z
  .strictObject({
    lineType: z.literal("Item").optional(),
    lineObjectNumber: numberField.optional(),
    itemId: z.uuid().optional(),
    description: text(100).optional(),
    quantity,
    directUnitCost: unitCost.optional(),
    expectedReceiptDate: date.optional(),
  })
  .refine(
    (body) => body.lineObjectNumber !== undefined || body.itemId !== undefined,
    {
      error: "lineObjectNumber or itemId is required",
    },
  );

export const purchaseLinePatchSchema = z
  .strictObject({
    description: text(100),
    quantity,
    directUnitCost: unitCost,
    expectedReceiptDate: date,
  })
  .partial();

export type CustomerCreate = z.infer<typeof customerCreateSchema>;
export type CustomerPatch = z.infer<typeof customerPatchSchema>;
export type VendorCreate = z.infer<typeof vendorCreateSchema>;
export type VendorPatch = z.infer<typeof vendorPatchSchema>;
export type PurchaseOrderCreate = z.infer<typeof purchaseOrderCreateSchema>;
export type PurchaseOrderPatch = z.infer<typeof purchaseOrderPatchSchema>;
export type PurchaseLineCreate = z.infer<typeof purchaseLineCreateSchema>;
export type PurchaseLinePatch = z.infer<typeof purchaseLinePatchSchema>;
