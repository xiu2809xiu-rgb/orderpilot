import { useTranslation } from "react-i18next";
import type { ItemDetail } from "@orderpilot/shared";
import { formatDay } from "@/lib/format";
import { SideFigure } from "./SideFigure";
import { units } from "./units";

/** The delivery of an item that was expected first: how many, when, and from whom. */
export function NextDelivery({
  item,
}: {
  item: Pick<ItemDetail, "purchaseLines" | "vendorName">;
}) {
  const { t } = useTranslation("master-data");
  const label = t("item.delivery.label");
  const [next] = item.purchaseLines;
  if (!next)
    return <SideFigure label={label} value={t("item.delivery.none")} />;
  const said = {
    units: units(t, next.outstandingQuantity),
    date: formatDay(next.expectedReceiptDate),
    no: next.purchaseOrderNo,
    vendor: item.vendorName,
    count: next.daysOverdue,
  };
  const late = next.daysOverdue > 0;
  return (
    <SideFigure
      label={label}
      late={late}
      value={t(late ? "item.delivery.late" : "item.delivery.on", said)}
      note={t(late ? "item.delivery.lateFrom" : "item.delivery.from", said)}
    />
  );
}
