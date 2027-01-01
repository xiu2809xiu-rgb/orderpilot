import type { OrderCaptureState, SalesOrderDetail } from "@orderpilot/shared";
import { isRevisable } from "@/features/orders/revisableOrder";

/**
 * Which sentence says what may still become of an order: its entry state, or,
 * while a revised PO can still be entered for it, that one only.
 */
export function entryWordsOf(
  detail: SalesOrderDetail,
): OrderCaptureState | "revisable" | "sample" {
  if (isRevisable(detail)) return "revisable";
  return detail.captureState ?? "sample";
}
