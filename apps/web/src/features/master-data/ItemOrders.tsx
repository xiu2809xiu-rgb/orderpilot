import { useTranslation } from "react-i18next";
import type { ItemDetail } from "@orderpilot/shared";
import { RecordLink, StatusBadge } from "@/components/common";
import { formatDay, formatQuantity } from "@/lib/format";
import { DaysLate } from "./DaysLate";
import { OrderNumber } from "./OrderNumber";
import { OrderState } from "./OrderState";
import { RecordList } from "./RecordList";
import type { RecordColumn } from "./RecordTable";
import "./record.css";

type OrderLine = ItemDetail["orderLines"][number];

/**
 * How an order stands for this item: how much it is short by while its SPR
 * waits, or which purchase order covers it once the SPR is approved. An order
 * the stock is enough for says what it says everywhere else.
 */
function LineState({ line }: { line: OrderLine }) {
  const { t } = useTranslation("master-data");
  const { shortfall, overdue, status } = line;
  if (!shortfall) return <OrderState status={status} overdue={overdue} />;
  const late = overdue ? <DaysLate days={overdue.daysOverdue} /> : null;
  if (shortfall.state === "waiting") {
    return (
      <span className="rec-state">
        <StatusBadge tone="danger">
          {t("item.orders.shortBy", {
            shortBy: formatQuantity(shortfall.shortBy),
          })}
        </StatusBadge>{" "}
        {late}
      </span>
    );
  }
  const received = shortfall.purchaseOrderStatus === "received";
  return (
    <span className="rec-state">
      {late}{" "}
      <StatusBadge tone={received ? "success" : "info"}>
        {t(received ? "item.orders.received" : "item.orders.onOrder", {
          po: shortfall.purchaseOrderNo ?? "",
        })}
      </StatusBadge>{" "}
      <span className="text-muted-foreground">{status}</span>
    </span>
  );
}

/** The open orders that need this item: the ones it is short for first, then the late ones. */
export function ItemOrders({ lines }: { lines: OrderLine[] }) {
  const { t } = useTranslation("master-data");
  const columns: RecordColumn<OrderLine>[] = [
    {
      id: "order",
      header: t("item.orders.order"),
      cell: (line) => <OrderNumber orderNo={line.orderNo} />,
    },
    {
      id: "customer",
      header: t("item.orders.customer"),
      cell: (line) => (
        <RecordLink
          to={`/master-data/customers/${line.customerNo}`}
          className="underline-offset-4 hover:underline"
        >
          {line.customerName}
        </RecordLink>
      ),
      phone: "hidden",
    },
    {
      id: "status",
      header: t("item.orders.status"),
      cell: (line) => <LineState line={line} />,
      phone: "under",
    },
    {
      id: "shipDate",
      header: t("item.orders.shipDate"),
      cell: (line) => (line.shipmentDate ? formatDay(line.shipmentDate) : ""),
      kind: "date",
      phone: "hidden",
    },
    {
      id: "quantity",
      header: t("item.orders.quantity"),
      cell: (line) => formatQuantity(line.quantity),
      kind: "number",
    },
  ];
  return (
    <RecordList
      title={t("item.orders.title")}
      caption={t("item.orders.caption")}
      columns={columns}
      rows={lines}
      rowKey={(line) => line.orderNo}
      emptyText={t("item.orders.empty")}
    />
  );
}
