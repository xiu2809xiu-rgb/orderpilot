import type { SalesOrderDetail } from "@orderpilot/shared";
import { isOverHere } from "@/features/directions/screens/orders/orderRow";

/** An order that has a PO version, which a revised PO can follow. */
export type RevisableOrder = SalesOrderDetail & { poVersionNo: number };

/**
 * Whether a revised PO can be entered for an order: it was entered here and
 * submitted, and it is not finished. Whether it still takes one at the stage it
 * has reached is the order flow's to say, when the PO version is confirmed.
 */
export function isRevisable(order: SalesOrderDetail): order is RevisableOrder {
  return (
    order.captureState === "submitted" &&
    order.poVersionNo !== null &&
    !isOverHere({ ...order, ownerRole: order.workflowOwnerRole })
  );
}
