import { z } from "zod";
import { mockRecordedSchema, orderNoSchema } from "./common.js";

/** Support's reason for cancelling an order held for short stock (#251, point 5). */
export const orderCancelInputSchema = z.object({
  reason: z.string().trim().min(1, "Say why").max(500),
});
export type OrderCancelInput = z.infer<typeof orderCancelInputSchema>;

export const orderCancelResultSchema = mockRecordedSchema.extend({
  orderNo: orderNoSchema,
  status: z.literal("Cancelled"),
});
export type OrderCancelResult = z.infer<typeof orderCancelResultSchema>;

/** A cancelled order's reason, and when, as its steps page shows them. */
export const orderCancellationSchema = z.object({
  reason: z.string().min(1),
  at: z.iso.datetime(),
});
export type OrderCancellation = z.infer<typeof orderCancellationSchema>;
