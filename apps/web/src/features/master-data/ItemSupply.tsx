import { useTranslation } from "react-i18next";
import type { ItemDetail } from "@orderpilot/shared";
import { maskedColumnReason } from "@/components/common";
import { Fold } from "@/components/parts/Fold";
import {
  purchaseLineColumns,
  purchaseLinePhoneText,
  sprColumns,
  sprPhoneText,
} from "./itemSupplyColumns";
import { RecordTable } from "./RecordTable";
import "./record.css";

/** What is on its way for an item: its open purchase orders and its SPRs, each behind a line, and only when there are some. */
export function ItemSupply({ item }: { item: ItemDetail }) {
  const { t } = useTranslation("master-data");
  const { purchaseLines, sprs } = item;
  return (
    <>
      {purchaseLines.length > 0 ? (
        <Fold
          summary={t("item.purchases.title", { count: purchaseLines.length })}
        >
          <div className="rec-fold-parts">
            <RecordTable
              caption={t("item.purchases.caption")}
              columns={purchaseLineColumns(
                t,
                purchaseLines.some((line) => line.sprRecordNo),
                maskedColumnReason(purchaseLines.map((line) => line.unitCost)),
              )}
              rows={purchaseLines}
              rowKey={(line) => line.purchaseOrderNo}
              phoneText={purchaseLinePhoneText(t)}
            />
          </div>
        </Fold>
      ) : null}
      {sprs.length > 0 ? (
        <Fold summary={t("item.sprs.title", { count: sprs.length })}>
          <div className="rec-fold-parts">
            <RecordTable
              caption={t("item.sprs.caption")}
              columns={sprColumns(t)}
              rows={sprs}
              rowKey={(spr) => spr.recordNo}
              phoneText={sprPhoneText(t)}
            />
          </div>
        </Fold>
      ) : null}
    </>
  );
}
