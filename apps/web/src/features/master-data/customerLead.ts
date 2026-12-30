import type { TFunction } from "i18next";
import type { CustomerDetail } from "@orderpilot/shared";
import { formatDay } from "@/lib/format";
import type { RecordLead } from "./recordLead";

/**
 * What matters first about a customer: how many of its orders are late, and
 * what the latest of them waits for. The orders come with the latest one first
 * and then by ship date. With none late it says how many are still to ship and
 * which is next. It never says "none is late", because an order entered here
 * is not followed for lateness.
 */
export function customerLead(
  { orders }: Pick<CustomerDetail, "orders">,
  t: TFunction,
): RecordLead {
  const late = orders.flatMap(({ orderNo, overdue }) =>
    overdue ? [{ orderNo, overdue }] : [],
  );
  const [latest] = late;
  if (latest) {
    const { daysOverdue, what, dueDate } = latest.overdue;
    return {
      sentence: t("customer.lead.late", { count: late.length }),
      tone: "late",
      note: t("customer.lead.lateNote", {
        no: latest.orderNo,
        count: daysOverdue,
        what,
        date: formatDay(dueDate),
      }),
    };
  }
  if (orders.length === 0) {
    return { sentence: t("customer.lead.none"), tone: "calm", note: null };
  }
  const next = orders.find((order) => order.shipmentDate !== null);
  return {
    sentence: t("customer.lead.toShip", { count: orders.length }),
    tone: "calm",
    note: next?.shipmentDate
      ? t("customer.lead.next", {
          no: next.orderNo,
          date: formatDay(next.shipmentDate),
        })
      : null,
  };
}
