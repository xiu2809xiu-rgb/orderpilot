import type { WorkflowNotice } from "@orderpilot/shared";
import { sprHref } from "@/features/directions/screens/home/homeLinks";

/**
 * The number a reminder names and the page it opens: its order, or the SPR when
 * that was raised from stock and no order waits on it. The bell and the
 * Reminders page both ask this, so one reminder never leads to two places.
 */
export function noticeSubject(
  { orderNo, ref }: Pick<WorkflowNotice, "orderNo" | "ref">,
  orderLink: (orderNo: string) => string,
): { readonly number: string; readonly href: string } {
  if (ref) return { number: ref.recordNo, href: sprHref(ref.recordNo) };
  // The API always gives one of the two.
  const number = orderNo ?? "";
  return { number, href: orderLink(number) };
}
