import type { TFunction } from "i18next";
import type { ItemDetail } from "@orderpilot/shared";
import {
  amountOf,
  MaskedColumnHeader,
  MaskedMoney,
  QuietDash,
  SprStateChip,
  StatusBadge,
  type MaskReason,
} from "@/components/common";
import { formatDay, formatQuantity } from "@/lib/format";
import { ExpectedOn } from "./ExpectedOn";
import { OrderNumber } from "./OrderNumber";
import type { RecordColumn } from "./RecordTable";
import { SprNumber } from "./SprNumber";
import { sayAll, units } from "./units";

type PurchaseLine = ItemDetail["purchaseLines"][number];
type Spr = ItemDetail["sprs"][number];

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
      orderNo && t("item.sprs.line.order", { order: orderNo }),
      requestedBy && t("item.sprs.line.person", { person: requestedBy }),
      needBy && t("item.sprs.line.needBy", { date: formatDay(needBy) }),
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
      cell: (spr) => <SprNumber recordNo={spr.recordNo} state={spr.state} />,
    },
    {
      id: "status",
      header: t("item.sprs.status"),
      cell: (spr) => <SprStateChip state={spr.state} />,
      phone: "under",
    },
    {
      id: "order",
      header: t("item.sprs.order"),
      // A draft covers no order: it is raised from stock.
      cell: ({ orderNo }) => orderNo && <OrderNumber orderNo={orderNo} />,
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
      cell: ({ needBy }) => needBy && formatDay(needBy),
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
