import type { TFunction } from "i18next";
import type { CustomerDetail } from "@orderpilot/shared";
import type { MaskReason } from "@/components/common";
import { formatDay } from "@/lib/format";
import { MaskedColumnHeader } from "./MaskedColumnHeader";
import { OrderNumber } from "./OrderNumber";
import { OrderState } from "./OrderState";
import { MaskedMoney, QuietDash } from "./pieces";
import type { RecordColumn } from "./RecordTable";

type CustomerOrder = CustomerDetail["orders"][number];

/** A value the role cannot read in any row is said once, in the header. */
export function customerOrderColumns(
  t: TFunction,
  valueReason: MaskReason | null,
): RecordColumn<CustomerOrder>[] {
  return [
    {
      id: "order",
      header: t("customer.orders.order"),
      cell: (order) => <OrderNumber orderNo={order.orderNo} />,
    },
    {
      id: "po",
      header: t("customer.orders.po"),
      cell: (order) => (
        <span className="font-mono">{order.externalDocumentNo}</span>
      ),
      phone: "hidden",
    },
    {
      id: "status",
      header: t("customer.orders.status"),
      cell: (order) => (
        <OrderState status={order.status} overdue={order.overdue} />
      ),
      phone: "under",
    },
    {
      id: "shipDate",
      header: t("customer.orders.shipDate"),
      cell: (order) =>
        order.shipmentDate ? formatDay(order.shipmentDate) : "",
      kind: "date",
      phone: "hidden",
    },
    {
      id: "value",
      header: t("customer.orders.value"),
      headerContent: valueReason ? (
        <MaskedColumnHeader
          label={t("customer.orders.value")}
          reason={valueReason}
        />
      ) : undefined,
      cell: (order) =>
        valueReason ? <QuietDash /> : <MaskedMoney field={order.amount} />,
      kind: "money",
    },
  ];
}
