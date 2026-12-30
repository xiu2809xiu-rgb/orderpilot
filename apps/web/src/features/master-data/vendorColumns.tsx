import type { TFunction } from "i18next";
import type { VendorDetail } from "@orderpilot/shared";
import { RecordLink, type MaskReason } from "@/components/common";
import { formatDay, formatQuantity } from "@/lib/format";
import { ExpectedOn } from "./ExpectedOn";
import { MaskedColumnHeader } from "./MaskedColumnHeader";
import { amountOf, AvailableFigure, MaskedMoney, QuietDash } from "./pieces";
import type { RecordColumn } from "./RecordTable";
import { SprNumber } from "./SprNumber";
import { StockRule } from "./StockRule";
import { sayAll, units } from "./units";

type PurchaseOrder = VendorDetail["openPurchaseOrders"][number];
type SuppliedItem = VendorDetail["items"][number];

/** What a phone says under a purchase order's number: "144 units, USD 5,000.00, ordered 18 Dec 2026". */
export const purchaseOrderPhoneText =
  (t: TFunction) =>
  (po: PurchaseOrder): string =>
    sayAll([
      units(t, po.outstandingQuantity),
      amountOf(po.total),
      t("table.ordered", { date: formatDay(po.orderDate) }),
    ]);

/**
 * Most purchase orders were not raised from an SPR: a column empty on every
 * row says nothing, so `fromSprs` brings it in only when one was. A total the
 * role cannot read in any row is said once, in the header.
 */
export function purchaseOrderColumns(
  t: TFunction,
  fromSprs: boolean,
  totalReason: MaskReason | null,
): RecordColumn<PurchaseOrder>[] {
  return [
    {
      id: "no",
      header: t("vendor.orders.no"),
      cell: (po) => <span className="font-mono">{po.no}</span>,
    },
    ...(fromSprs
      ? [
          {
            id: "spr",
            header: t("vendor.orders.spr"),
            cell: (po: PurchaseOrder) => (
              <SprNumber recordNo={po.sprRecordNo} />
            ),
            phone: "under" as const,
          },
        ]
      : []),
    {
      id: "expected",
      header: t("vendor.orders.expected"),
      cell: (po) => (
        <ExpectedOn date={po.expectedReceiptDate} daysLate={po.daysOverdue} />
      ),
    },
    {
      id: "orderDate",
      header: t("vendor.orders.orderDate"),
      cell: (po) => formatDay(po.orderDate),
      kind: "date",
      phone: "hidden",
    },
    {
      id: "quantity",
      header: t("vendor.orders.quantity"),
      cell: (po) => formatQuantity(po.outstandingQuantity),
      kind: "number",
      phone: "hidden",
    },
    {
      id: "total",
      header: t("vendor.orders.total"),
      headerContent: totalReason ? (
        <MaskedColumnHeader
          label={t("vendor.orders.total")}
          reason={totalReason}
        />
      ) : undefined,
      cell: (po) =>
        totalReason ? <QuietDash /> : <MaskedMoney field={po.total} />,
      kind: "money",
      phone: "hidden",
    },
  ];
}

export function suppliedItemColumns(
  t: TFunction,
): RecordColumn<SuppliedItem>[] {
  return [
    {
      id: "no",
      header: t("vendor.items.no"),
      cell: (item) => (
        <RecordLink
          to={`/master-data/items/${item.no}`}
          className="font-mono font-medium text-primary underline-offset-4 hover:underline"
        >
          {item.no}
        </RecordLink>
      ),
    },
    {
      id: "description",
      header: t("vendor.items.description"),
      cell: (item) => item.description,
      phone: "under",
    },
    {
      id: "vendorItemNo",
      header: t("vendor.items.vendorItemNo"),
      cell: (item) => <span className="font-mono">{item.vendorItemNo}</span>,
      phone: "hidden",
    },
    {
      id: "available",
      header: t("vendor.items.available"),
      // Short and Low show in this column, so their rule is in its head.
      headerContent: (
        <span className="inline-flex items-center gap-1">
          {t("vendor.items.available")}
          <StockRule />
        </span>
      ),
      cell: (item) => (
        <AvailableFigure
          value={item.availableStock}
          availability={item.availability}
        />
      ),
      kind: "number",
    },
  ];
}
