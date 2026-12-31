import { RecordLink } from "@/components/common";

/** The order that was made from the document, or that it is attached to. A link only for who may read orders. */
export function DocumentOrder({
  orderNo,
  opens,
}: {
  orderNo: string | null;
  opens: boolean;
}) {
  if (orderNo === null || !opens) return orderNo;
  return <RecordLink to={`/orders/${orderNo}`}>{orderNo}</RecordLink>;
}
