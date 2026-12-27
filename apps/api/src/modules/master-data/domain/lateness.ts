// What is late in master data, and what a record's page puts first. Pure rules:
// the caller says which day it is.
import type { MasterDataPurchaseOrder } from "./master-data-reader.js";

const DAY_MS = 86_400_000;
/** Where an order with no shipment date stands among the dates: after them all. */
const NO_DATE = "9999-12-31";

/**
 * Whole days an open purchase order is past the day its goods were expected.
 * 0 on that day itself, before it, and once the goods are in.
 */
export function deliveryDaysOverdue(
  po: Pick<MasterDataPurchaseOrder, "status" | "expectedReceiptDate">,
  today: string,
): number {
  if (po.status !== "open") return 0;
  const days =
    (Date.parse(today) - Date.parse(po.expectedReceiptDate)) / DAY_MS;
  return Math.max(0, Math.round(days));
}

/** The delivery expected first is first, so a late one leads. */
export function byExpected(
  a: { readonly expectedReceiptDate: string },
  b: { readonly expectedReceiptDate: string },
): number {
  return a.expectedReceiptDate.localeCompare(b.expectedReceiptDate);
}

interface RankedOrder {
  readonly orderNo: string;
  readonly shipmentDate: string | null;
  readonly overdue: { readonly daysOverdue: number } | null;
}

/** The order that is late the longest first, then what ships soonest. One with no shipment date comes last. */
export function byLateness(a: RankedOrder, b: RankedOrder): number {
  return (
    (b.overdue?.daysOverdue ?? 0) - (a.overdue?.daysOverdue ?? 0) ||
    (a.shipmentDate ?? NO_DATE).localeCompare(b.shipmentDate ?? NO_DATE) ||
    a.orderNo.localeCompare(b.orderNo, "en")
  );
}

interface NeedingOrder extends RankedOrder {
  readonly shortfall: { readonly state: "waiting" | "covered" } | null;
}

/** The orders an item is short for first, then the late ones, then what ships soonest. */
export function byNeed(a: NeedingOrder, b: NeedingOrder): number {
  const waits = ({ shortfall }: NeedingOrder): number =>
    shortfall?.state === "waiting" ? 1 : 0;
  return waits(b) - waits(a) || byLateness(a, b);
}
