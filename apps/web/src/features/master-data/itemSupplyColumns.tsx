import type { TFunction } from "i18next";
import type { ItemDetail } from "@orderpilot/shared";
import { StatusBadge, type MaskReason } from "@/components/common";
import { formatDay, formatQuantity } from "@/lib/format";
import { ExpectedOn } from "./ExpectedOn";
import { MaskedColumnHeader } from "./MaskedColumnHeader";
import { OrderNumber } from "./OrderNumber";
import { amountOf, MaskedMoney, QuietDash } from "./pieces";
import type { RecordColumn } from "./RecordTable";
import { SprNumber } from "./SprNumber";
import { sayAll, units } from "./units";

type PurchaseLine = ItemDetail["purchaseLines"][number];
type Spr = ItemDetail["sprs"][number];

const SPR_TONE = {
  suggested: "neutral",
  submitted: "info",
  approved: "success",
} as const;

/** What a phone says under a purchase order's number: "300 units, USD 12.00 each, ordered 20 Oct 2026". */
export const purchaseLinePhoneText =
  (t: TFunction) =>
  (line: PurchaseLine): string => {
    const amount = amountOf(line.unitCost);
    return sayAll([
      units(t, line.outstandingQuantity),
      amount === null ? null : t("table.each", { amount }),
      t("table.ordered", { date: formatDay(line.orderDate) }),
    ]);
  };

/**
 * The open purchase orders of an item. As on the vendor's page, an SPR column
 * empty on every row stays out, and costs that the role cannot read in any row
 * are said to be hidden once, in the header.
 */
export function purchaseLineColumns(
  t: TFunction,
  fromSprs: boolean,
  costReason: MaskReason | null,
): RecordColumn<PurchaseLine>[] {
  return [
    {
      id: "no",
      header: t("item.purchases.no"),
      cell: (line) => <span className="font-mono">{line.purchaseOrderNo}</span>,
    },
    ...(fromSprs
      ? [
          {
            id: "spr",
            header: t("item.purchases.spr"),
            cell: (line: PurchaseLine) => (
              <SprNumber recordNo={line.sprRecordNo} />
            ),
            phone: "under" as const,
          },
        ]
      : []),
    {
      id: "expected",
      header: t("item.purchases.expected"),
      cell: (line) => (
        <ExpectedOn
          date={line.expectedReceiptDate}
          daysLate={line.daysOverdue}
        />
      ),
    },
    {
      id: "orderDate",
      header: t("item.purchases.orderDate"),
      cell: (line) => formatDay(line.orderDate),
      kind: "date",
      phone: "hidden",
    },
    {
      id: "quantity",
      header: t("item.purchases.quantity"),
      cell: (line) => formatQuantity(line.outstandingQuantity),
      kind: "number",
      phone: "hidden",
    },
    {
      id: "unitCost",
      header: t("item.purchases.unitCost"),
      headerContent: costReason ? (
        <MaskedColumnHeader
          label={t("item.purchases.unitCost")}
          reason={costReason}
        />
      ) : undefined,
      cell: (line) =>
        costReason ? <QuietDash /> : <MaskedMoney field={line.unitCost} />,
      kind: "money",
      phone: "hidden",
    },
  ];
}

/** What a phone says under an SPR's number. A role that may not open the SPR has no other place for it. */
export const sprPhoneText =
  (t: TFunction) =>
  ({
    orderNo,
    requestedBy,
    needBy,
    navisionNo,
    purchaseOrderStatus,
  }: Spr): string =>
    sayAll([
      t("item.sprs.line", {
        order: orderNo,
        person: requestedBy,
        date: formatDay(needBy),
      }),
      navisionNo && purchaseOrderStatus
        ? t(`item.sprs.lineEnd.${purchaseOrderStatus}`, { po: navisionNo })
        : navisionNo,
    ]);

/** The SPRs of an item, each with the purchase order that came from it. */
export function sprColumns(t: TFunction): RecordColumn<Spr>[] {
  return [
    {
      id: "recordNo",
      header: t("item.sprs.recordNo"),
      cell: (spr) => <SprNumber recordNo={spr.recordNo} />,
    },
    {
      id: "status",
      header: t("item.sprs.status"),
      cell: (spr) => (
        <StatusBadge tone={SPR_TONE[spr.status]}>
          {t(`item.sprs.statuses.${spr.status}`)}
        </StatusBadge>
      ),
      phone: "under",
    },
    {
      id: "order",
      header: t("item.sprs.order"),
      cell: (spr) => <OrderNumber orderNo={spr.orderNo} />,
      phone: "hidden",
    },
    {
      id: "requestedBy",
      header: t("item.sprs.requestedBy"),
      cell: (spr) => spr.requestedBy,
      phone: "hidden",
    },
    {
      id: "needBy",
      header: t("item.sprs.needBy"),
      cell: (spr) => formatDay(spr.needBy),
      kind: "date",
      phone: "hidden",
    },
    {
      id: "navisionNo",
      header: t("item.sprs.navisionNo"),
      cell: (spr) =>
        spr.navisionNo ? (
          <span className="rec-state">
            <span className="font-mono">{spr.navisionNo}</span>{" "}
            {spr.purchaseOrderStatus ? (
              <StatusBadge
                tone={
                  spr.purchaseOrderStatus === "received" ? "success" : "info"
                }
              >
                {t(`item.sprs.purchaseOrder.${spr.purchaseOrderStatus}`)}
              </StatusBadge>
            ) : null}
          </span>
        ) : null,
      phone: "hidden",
    },
    {
      id: "quantity",
      header: t("item.sprs.quantity"),
      cell: (spr) => formatQuantity(spr.quantity),
      kind: "number",
    },
  ];
}
