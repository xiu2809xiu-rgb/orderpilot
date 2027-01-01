import type { TFunction } from "i18next";
import type { ItemDetail } from "@orderpilot/shared";
import { formatDay, formatQuantity } from "@/lib/format";
import type { RecordLead } from "./recordLead";

const MONTH = new Intl.DateTimeFormat("en-SG", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** "November 2026" from "2026-11". The API names the month of every new item. */
const inWords = (month: string | null): string =>
  month === null ? "" : MONTH.format(new Date(`${month}-01`));

type LeadItem = Pick<
  ItemDetail,
  | "cover"
  | "inventory"
  | "qtyOnSalesOrder"
  | "qtyOnPurchOrder"
  | "salesOrderBreakdown"
>;

/** "Stock lasts 1.2 months, until 6 Feb 2027". */
function howLong({ cover }: LeadItem, t: TFunction): string {
  const { monthsOfCover, runsOutOn } = cover;
  // The API gives no day that is further off than that.
  if (runsOutOn === null) return t("item.lead.lastsYears");
  const date = formatDay(runsOutOn);
  return Number(monthsOfCover) > 0
    ? t("item.lead.lasts", { months: monthsOfCover, date })
    : t("item.lead.lastsUntil", { date });
}

/**
 * Whether open orders need all that is on hand. Business Central's figure can
 * leave out the ones that no purchase order covers yet, and it has none of those
 * entered in OrderPilot. The page lists them all, so the larger sum holds.
 */
function allNeeded(item: LeadItem): boolean {
  const { listed, heldOut, heldOutCounted } = item.salesOrderBreakdown;
  const apart = heldOutCounted ? 0 : Number(heldOut);
  const needed = Math.max(
    Number(item.qtyOnSalesOrder) + apart,
    Number(listed) + Number(heldOut),
  );
  return needed >= Number(item.inventory);
}

/** The first sentence under every item that has stock. */
function onHand(item: LeadItem, t: TFunction): string {
  const stock = { onHand: formatQuantity(item.inventory) };
  return allNeeded(item)
    ? t("item.lead.onHandNeeded", stock)
    : t("item.lead.onHand", stock);
}

/**
 * What matters first about an item: how long its stock lasts, or why nobody can
 * say (ADR 0138). The line under it is what that stands on. Two things are not
 * in the figure, so the line says them: the goods on order, whether there are
 * few or more of them than on hand, and open orders that need all there is.
 */
export function itemLead(item: LeadItem, t: TFunction): RecordLead {
  const { state, sold3m, firstSoldIn } = item.cover;
  const said = {
    sold: formatQuantity(sold3m ?? "0"),
    onOrder: formatQuantity(item.qtyOnPurchOrder),
    month: inWords(firstSoldIn),
  };
  const ordered = Number(item.qtyOnPurchOrder) > 0;
  const onOrder = ordered ? [t("item.lead.onOrder", said)] : [];
  // That none is left is certain, also when nothing was sold or nobody could read what was.
  if (state === "out" || Number(item.inventory) <= 0)
    return {
      sentence: t("item.lead.out"),
      tone: "low",
      note: (sold3m === null
        ? [...onOrder, t("item.lead.unreadWhy")]
        : [t("item.lead.sold", said), ...onOrder]
      ).join(" "),
    };
  const calm = (sentence: string, ...rest: string[]): RecordLead => ({
    sentence,
    tone: "calm",
    note: [onHand(item, t), ...rest].join(" "),
  });
  switch (state) {
    case "lasts":
      return calm(
        howLong(item, t),
        t("item.lead.sold", said),
        ...(ordered ? [t("item.lead.notCounted", said)] : []),
      );
    case "unsold":
      return calm(t("item.lead.unsold"), ...onOrder, t("item.lead.unsoldWhy"));
    case "new":
      return calm(
        t("item.lead.new"),
        t("item.lead.soldSince", said),
        ...onOrder,
      );
    case "unread":
      return calm(t("item.lead.unread"), ...onOrder, t("item.lead.unreadWhy"));
  }
}
