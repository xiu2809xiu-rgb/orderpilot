import { RecordLink } from "@/components/common";

/** An order's number, as the link to the order's own page. */
export function OrderNumber({ orderNo }: { orderNo: string }) {
  return (
    <RecordLink
      to={`/orders/${orderNo}`}
      className="font-mono font-medium text-primary underline-offset-4 hover:underline"
    >
      {orderNo}
    </RecordLink>
  );
}
