import type {
  CreateSalesOrderBody,
  SalesOrderDetail,
} from "@orderpilot/shared";

/** An order that has a PO version, which a revised PO can follow. */
export type RevisableOrder = SalesOrderDetail & { poVersionNo: number };

/**
 * Whether a revised PO can be entered for an order: it was entered here and
 * submitted, and the order flow says that it takes another PO version at the
 * step it has reached.
 */
export function isRevisable(order: SalesOrderDetail): order is RevisableOrder {
  return order.poVersionNo !== null && order.poRevision === "open";
}

/**
 * Whether a typed PO describes an item in words that the order has for none of
 * its lines. Such a description is saved with the PO version, and a comparison
 * goes by item, quantity and price, so it does not show there. An item that is
 * new to the order shows as added.
 */
export function describesAnew(
  order: SalesOrderDetail,
  body: CreateSalesOrderBody,
): boolean {
  return body.lines.some(({ itemNo, description }) => {
    const words = description?.trim() ?? "";
    const same = order.lines.filter((line) => line.itemNo === itemNo);
    return (
      words !== "" &&
      same.length > 0 &&
      same.every((line) => line.description.trim() !== words)
    );
  });
}
