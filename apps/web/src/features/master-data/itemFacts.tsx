import type { TFunction } from "i18next";
import type { ItemDetail } from "@orderpilot/shared";
import { RecordLink } from "@/components/common";
import { MaskedMoney, type KeyFact } from "./pieces";

/** What few people need about an item: its price and cost, masked by role, and where it comes from. */
export function itemFacts(item: ItemDetail, t: TFunction): KeyFact[] {
  return [
    {
      id: "price",
      label: t("item.details.price"),
      value: <MaskedMoney field={item.unitPrice} />,
    },
    {
      id: "cost",
      label: t("item.details.cost"),
      value: <MaskedMoney field={item.unitCost} />,
    },
    {
      id: "vendor",
      label: t("item.details.vendor"),
      value: (
        <RecordLink
          to={`/master-data/vendors/${item.vendorNo}`}
          className="text-primary underline-offset-4 hover:underline"
        >
          {item.vendorName}
        </RecordLink>
      ),
    },
    {
      id: "vendorItemNo",
      label: t("item.details.vendorItemNo"),
      value: <span className="font-mono">{item.vendorItemNo}</span>,
    },
    { id: "brand", label: t("item.details.brand"), value: item.brand },
    {
      id: "category",
      label: t("item.details.category"),
      value: t(`categories.${item.category}`),
    },
    {
      id: "unit",
      label: t("item.details.unit"),
      value: item.baseUnitOfMeasure,
    },
  ];
}
