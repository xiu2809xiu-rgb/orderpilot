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

/** Whether open orders need all that is on hand, those that no purchase order covers yet too. */
function allNeeded(item: LeadItem): boolean {
  const { heldOut, heldOutCounted } = item.salesOrderBreakdown;
  const apart = heldOutCounted ? 0 : Number(heldOut);
  return Number(item.qtyOnSalesOrder) + apart >= Number(item.inventory);
}

/**
 * What matters first about an item: how long its stock lasts, or why nobody can
 * say (ADR 0138). The line under it is what that stands on. Two things are not
 * in the figure, so the line says them: the goods on order, whether there are
 * few or more of them than on hand, and open orders that need all there is.
 */
export function itemLead(item: LeadItem, t: TFunction): RecordLead {
  const { state, sold3m, firstSoldIn } = item.cover;
  const ordered = Number(item.qtyOnPurchOrder) > 0;
  const said = {
    onHand: formatQuantity(item.inventory),
    onOrder: formatQuantity(item.qtyOnPurchOrder),
    sold: formatQuantity(sold3m ?? "0"),
  };
  const stock = ordered
    ? t("item.lead.stockAndOrder", said)
    : t("item.lead.stock", said);
  // That none is left is certain, also when nothing was sold or nobody could read what was.
  if (state === "out" || Number(item.inventory) <= 0) {
    const sold = ordered
      ? t("item.lead.outNoteOrdered", said)
      : t("item.lead.outNote", said);
    return {
      sentence: t("item.lead.out"),
      tone: "low",
      note: sold3m === null ? t("item.lead.unreadNote", { stock }) : sold,
    };
  }
  switch (state) {
    case "lasts":
      return {
        sentence: howLong(item, t),
        tone: "calm",
        note: [
          allNeeded(item)
            ? t("item.lead.lastsNoteNeeded", said)
            : t("item.lead.lastsNote", said),
          ...(ordered ? [t("item.lead.notCounted", said)] : []),
        ].join(" "),
      };
    case "unsold":
      return {
        sentence: t("item.lead.unsold"),
        tone: "calm",
        note: t("item.lead.unsoldNote", { stock }),
      };
    case "new":
      return {
        sentence: t("item.lead.new"),
        tone: "calm",
        note: t("item.lead.newNote", {
          ...said,
          stock,
          month: inWords(firstSoldIn),
        }),
      };
    case "unread":
      return {
        sentence: t("item.lead.unread"),
        tone: "calm",
        note: t("item.lead.unreadNote", { stock }),
      };
  }
}
