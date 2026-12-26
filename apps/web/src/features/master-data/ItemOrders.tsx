import { useTranslation } from "react-i18next";
import type { ItemDetail } from "@orderpilot/shared";
import { RecordLink, SectionCard, StatusBadge } from "@/components/common";
import { formatDay, formatQuantity } from "@/lib/format";
import { RecordTable, type RecordColumn } from "./RecordTable";

type OrderLine = ItemDetail["orderLines"][number];

/**
 * A short line says where it stands: held out while its SPR waits, or covered
 * by the purchase order the approved SPR raised, which is on its way or in.
 */
function Note({ line, counted }: { line: OrderLine; counted: boolean }) {
  const { t } = useTranslation("master-data");
  const { shortfall } = line;
  if (!shortfall) return null;
  if (line.heldOut) {
    return (
      <StatusBadge tone="warning">
        {t(counted ? "item.orders.heldOutCounted" : "item.orders.heldOut")}
      </StatusBadge>
    );
  }
  const figures = {
    ordered: formatQuantity(shortfall.ordered),
    available: formatQuantity(shortfall.availableStock),
    shortBy: formatQuantity(shortfall.shortBy),
    po: shortfall.purchaseOrderNo ?? "",
  };
  const received = shortfall.purchaseOrderStatus === "received";
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <StatusBadge tone={received ? "success" : "info"}>
        {t(received ? "item.orders.received" : "item.orders.onOrder", figures)}
      </StatusBadge>
      <span className="text-muted-foreground">
        {t("item.orders.covered", figures)}
      </span>
    </span>
  );
}

/**
 * The open orders holding this item, and how they make up On sales orders. The
 * sum is spelt out under the table: the counted lines are On sales orders, and
 * any short line held out of it is the demand under review.
 */
export function ItemOrders({ item }: { item: ItemDetail }) {
  const { t } = useTranslation("master-data");
  const { listed, heldOut, heldOutCounted } = item.salesOrderBreakdown;
  const columns: RecordColumn<OrderLine>[] = [
    {
      id: "order",
      header: t("item.orders.order"),
      cell: (line) => (
        <RecordLink
          to={`/orders/${line.orderNo}`}
          className="font-mono font-medium text-primary underline-offset-4 hover:underline"
        >
          {line.orderNo}
        </RecordLink>
      ),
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
    },
    {
      id: "status",
      header: t("item.orders.status"),
      cell: (line) => <StatusBadge>{line.status}</StatusBadge>,
    },
    {
      id: "orderDate",
      header: t("item.orders.orderDate"),
      cell: (line) => formatDay(line.orderDate),
      kind: "date",
    },
    {
      id: "quantity",
      header: t("item.orders.quantity"),
      cell: (line) => formatQuantity(line.quantity),
      kind: "number",
    },
    {
      id: "note",
      header: t("item.orders.note"),
      cell: (line) => <Note line={line} counted={heldOutCounted} />,
      wrap: true,
    },
  ];
  return (
    <SectionCard
      title={t("item.orders.title", { count: item.orderLines.length })}
      description={t("item.orders.description")}
    >
      <div id="item-orders" className="scroll-mt-s4 space-y-s2">
        <RecordTable
          caption={t("item.orders.caption")}
          columns={columns}
          rows={item.orderLines}
          rowKey={(line) => line.orderNo}
          emptyText={t("item.orders.empty")}
        />
        <dl className="grid grid-cols-[1fr_auto] gap-x-s3 gap-y-1 text-sm sm:grid-cols-[auto_auto] sm:justify-start">
          <dt className="text-muted-foreground">
            {t(
              heldOutCounted
                ? "item.orders.listedCounted"
                : "item.orders.listed",
            )}
          </dt>
          <dd data-numeric className="text-right tabular-nums">
            {formatQuantity(listed)}
          </dd>
          {/* Where the source counts held-out lines, the two parts add up to the figure below them. */}
          {heldOutCounted && Number(heldOut) > 0 ? (
            <>
              <dt className="text-muted-foreground">
                {t("item.orders.heldOutTotalCounted")}
              </dt>
              <dd data-numeric className="text-right tabular-nums">
                {formatQuantity(heldOut)}
              </dd>
            </>
          ) : null}
          <dt className="font-medium">{t("item.stock.qtyOnSalesOrder")}</dt>
          <dd data-numeric className="text-right font-medium tabular-nums">
            {formatQuantity(item.qtyOnSalesOrder)}
          </dd>
          {!heldOutCounted && Number(heldOut) > 0 ? (
            <>
              <dt className="text-muted-foreground">
                {t("item.orders.heldOutTotal")}
              </dt>
              <dd data-numeric className="text-right tabular-nums">
                {formatQuantity(heldOut)}
              </dd>
            </>
          ) : null}
        </dl>
        {heldOutCounted && Number(heldOut) > 0 ? (
          <p className="max-w-prose text-sm text-muted-foreground">
            {t("item.orders.countedNote")}
          </p>
        ) : null}
      </div>
    </SectionCard>
  );
}
