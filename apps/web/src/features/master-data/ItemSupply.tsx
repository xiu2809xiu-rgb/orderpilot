import { useTranslation } from "react-i18next";
import type { ItemDetail } from "@orderpilot/shared";
import { StatusBadge } from "@/components/common";
import { Fold } from "@/components/parts/Fold";
import { formatDay, formatQuantity } from "@/lib/format";
import { ExpectedOn } from "./ExpectedOn";
import { OrderNumber } from "./OrderNumber";
import { MaskedMoney } from "./pieces";
import { RecordTable, type RecordColumn } from "./RecordTable";
import { SprNumber } from "./SprNumber";
import "./record.css";

type PurchaseLine = ItemDetail["purchaseLines"][number];
type Spr = ItemDetail["sprs"][number];

const SPR_TONE = {
  suggested: "neutral",
  submitted: "info",
  approved: "success",
} as const;

/** What is on its way for an item: its open purchase orders and its SPRs, each behind a line, and only when there are some. */
export function ItemSupply({ item }: { item: ItemDetail }) {
  const { t } = useTranslation("master-data");
  const { purchaseLines, sprs } = item;
  // Most purchase orders were not raised from an SPR.
  const fromSprs = purchaseLines.some((line) => line.sprRecordNo !== null);
  const purchaseColumns: RecordColumn<PurchaseLine>[] = [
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
            phone: "hidden" as const,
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
    },
    {
      id: "unitCost",
      header: t("item.purchases.unitCost"),
      cell: (line) => <MaskedMoney field={line.unitCost} />,
      kind: "money",
      phone: "hidden",
    },
  ];
  const sprColumns: RecordColumn<Spr>[] = [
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
  return (
    <>
      {purchaseLines.length > 0 ? (
        <Fold
          summary={t("item.purchases.title", { count: purchaseLines.length })}
        >
          <div className="rec-fold-parts">
            <RecordTable
              caption={t("item.purchases.caption")}
              columns={purchaseColumns}
              rows={purchaseLines}
              rowKey={(line) => line.purchaseOrderNo}
            />
          </div>
        </Fold>
      ) : null}
      {sprs.length > 0 ? (
        <Fold summary={t("item.sprs.title", { count: sprs.length })}>
          <div className="rec-fold-parts">
            <RecordTable
              caption={t("item.sprs.caption")}
              columns={sprColumns}
              rows={sprs}
              rowKey={(spr) => spr.recordNo}
            />
          </div>
        </Fold>
      ) : null}
    </>
  );
}
