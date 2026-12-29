import type { TFunction } from "i18next";
import type { VendorDetail } from "@orderpilot/shared";
import { formatDay } from "@/lib/format";
import type { RecordLead } from "./recordLead";
import { units } from "./units";

/**
 * What matters first about a vendor: how many of its deliveries are late, or
 * when the next one is expected. The purchase orders come with the one that
 * was expected first at the top, so a late one leads.
 */
export function vendorLead(
  { openPurchaseOrders }: Pick<VendorDetail, "openPurchaseOrders">,
  t: TFunction,
): RecordLead {
  const [first] = openPurchaseOrders;
  if (!first) {
    return { sentence: t("vendor.lead.none"), tone: "calm", note: null };
  }
  const said = {
    no: first.no,
    date: formatDay(first.expectedReceiptDate),
    units: units(t, first.outstandingQuantity),
  };
  const late = openPurchaseOrders.filter((po) => po.daysOverdue > 0).length;
  if (late > 0) {
    return {
      sentence: t("vendor.lead.late", { count: late }),
      tone: "late",
      note: t("vendor.lead.lateNote", { ...said, count: first.daysOverdue }),
    };
  }
  return {
    sentence: t("vendor.lead.next", said),
    tone: "calm",
    note: t("vendor.lead.nextNote", said),
  };
}
