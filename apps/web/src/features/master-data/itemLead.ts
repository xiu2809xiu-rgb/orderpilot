import type { TFunction } from "i18next";
import { LOW_STOCK_THRESHOLD, type ItemDetail } from "@orderpilot/shared";
import { formatQuantity } from "@/lib/format";
import type { RecordLead } from "./recordLead";

/**
 * What matters first about an item: which order it is short for, or how much of
 * it is available. When several orders wait for it, their figures are not added
 * up, because each is worked out against the same stock.
 */
export function itemLead(
  item: Pick<ItemDetail, "orderLines" | "availability" | "availableStock">,
  t: TFunction,
): RecordLead {
  const waiting = item.orderLines.flatMap(({ orderNo, shortfall }) =>
    shortfall?.state === "waiting" ? [{ orderNo, shortfall }] : [],
  );
  const [first] = waiting;
  if (first) {
    const { ordered, availableStock, shortBy } = first.shortfall;
    return {
      sentence:
        waiting.length === 1
          ? t("item.lead.short", { shortBy: formatQuantity(shortBy) })
          : t("item.lead.shortOrders", { count: waiting.length }),
      tone: "late",
      note: t("item.lead.shortNote", {
        no: first.orderNo,
        ordered: formatQuantity(ordered),
        available: formatQuantity(availableStock),
      }),
    };
  }
  const available = formatQuantity(item.availableStock);
  if (item.availability === "short") {
    // The source calls it short and names no order that waits for it.
    return {
      sentence: t("item.lead.shortNow", { available }),
      tone: "late",
      note: null,
    };
  }
  if (item.availability === "low") {
    return {
      sentence: t("item.lead.low", { available }),
      tone: "low",
      note: t("item.lead.lowNote", { threshold: LOW_STOCK_THRESHOLD }),
    };
  }
  return {
    sentence: t("item.lead.ok", { available }),
    tone: "calm",
    note: null,
  };
}
