import { z } from "zod";
import { mockRecordedSchema, orderNoSchema } from "./common.js";

/** The product manager's answer to the stock check (#251, point 4). */
export const stockCheckInputSchema = z.object({
  stockCoversOrder: z.boolean(),
});
export type StockCheckInput = z.infer<typeof stockCheckInputSchema>;

/**
 * What follows a stock check: the PI when the stock covers the order, the SPR
 * for a sample with a suggested one, or the short-stock hold, with Support
 * asking the customer for a revised PO.
 */
export const STOCK_CHECK_NEXT = [
  "SEND_PI",
  "RAISE_SPR",
  "REQUEST_PO_REVISION",
] as const;

export const stockCheckResultSchema = mockRecordedSchema.extend({
  orderNo: orderNoSchema,
  /** Null once the check is undone. */
  stockCoversOrder: z.boolean().nullable(),
  /** The task the check opened; null once it is undone. */
  next: z.enum(STOCK_CHECK_NEXT).nullable(),
});
export type StockCheckResult = z.infer<typeof stockCheckResultSchema>;
