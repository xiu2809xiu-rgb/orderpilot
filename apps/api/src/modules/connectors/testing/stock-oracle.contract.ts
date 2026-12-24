import { SAMPLE_SCREEN_STATES } from "@orderpilot/synthetic-data";
import type { SyntheticDataset } from "@orderpilot/synthetic-data";

export interface StockOracle {
  /** What each item's Qty. on Sales Order should be in Business Central mode. */
  readonly onSalesOrder: ReadonlyMap<string, number>;
  /** What is still to arrive on each item's open purchase orders. */
  readonly onPurchaseOrder: ReadonlyMap<string, number>;
  readonly salesOrderCount: number;
  readonly salesItemLineCount: number;
  readonly purchaseItemLineCount: number;
}

const INVOICED = SAMPLE_SCREEN_STATES.indexOf("sample-invoiced");

/**
 * The expected stock, worked out from the dataset's ORDERS with plain
 * arithmetic, by the rule written in ADR 0102: an order is in Business Central
 * until it is invoiced; its lines count while it is Open or Released (the
 * API's Draft and Open); only Item lines count; a line is what is left to ship,
 * never below zero. It shares no code with the adapter and reads no mock
 * record, so a mistake in one cannot hide in the other. The rule for which
 * orders the mock holds is repeated here on purpose.
 */
export function stockOracleOf(
  dataset: SyntheticDataset,
  /** True counts an order In Review too: the design's first rule, kept to show what the status filter changes. */
  options: { readonly countInReview?: boolean } = {},
): StockOracle {
  const onSalesOrder = new Map<string, number>();
  const onPurchaseOrder = new Map<string, number>();
  let salesOrderCount = 0;
  let salesItemLineCount = 0;
  let purchaseItemLineCount = 0;
  for (const order of dataset.orders) {
    const held = order.header.navisionStatus !== null;
    const stillOpen =
      SAMPLE_SCREEN_STATES.indexOf(order.sampleScreenState) < INVOICED;
    if (!held || !stillOpen) continue;
    salesOrderCount += 1;
    const counts =
      order.header.navisionStatus === "Open" ||
      order.header.navisionStatus === "Released" ||
      options.countInReview === true;
    for (const line of order.lines) {
      if (line.type !== "Item") continue;
      salesItemLineCount += 1;
      if (!counts) continue;
      const open = Math.max(
        0,
        Number(line.quantity) - Number(line.quantityShipped),
      );
      onSalesOrder.set(line.no, (onSalesOrder.get(line.no) ?? 0) + open);
    }
  }
  for (const po of dataset.purchaseOrders) {
    if (po.status !== "open") continue;
    for (const line of po.lines) {
      purchaseItemLineCount += 1;
      onPurchaseOrder.set(
        line.no,
        (onPurchaseOrder.get(line.no) ?? 0) + Number(line.outstandingQuantity),
      );
    }
  }
  return {
    onSalesOrder,
    onPurchaseOrder,
    salesOrderCount,
    salesItemLineCount,
    purchaseItemLineCount,
  };
}
