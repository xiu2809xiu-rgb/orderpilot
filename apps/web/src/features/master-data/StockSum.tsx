import { useTranslation } from "react-i18next";
import { LOW_STOCK_THRESHOLD, type ItemDetail } from "@orderpilot/shared";
import { Fold } from "@/components/parts/Fold";
import { formatQuantity } from "@/lib/format";
import "./record.css";

/**
 * The stock as the sum it is, one figure under the other, so that anyone can
 * check Available against the three it comes from. Orders that no purchase
 * order covers yet are the one thing the figures do not show by themselves, so
 * a line says whether they are in them.
 */
export function StockSum({ item }: { item: ItemDetail }) {
  const { t } = useTranslation("master-data");
  const { heldOut, heldOutCounted } = item.salesOrderBreakdown;
  const parts = [
    ["", "inventory"],
    ["-", "qtyOnSalesOrder"],
    ["+", "qtyOnPurchOrder"],
    ["=", "availableStock"],
  ] as const;
  return (
    <Fold summary={t("item.stock.title")}>
      <div className="rec-fold-parts">
        <dl className="rec-sum">
          {parts.map(([sign, part]) => (
            <div key={part}>
              <dt>
                <span className="rec-sign" aria-hidden="true">
                  {sign}
                </span>
                {t(`item.stock.${part}`)}
              </dt>
              <dd className="tabular-nums">{formatQuantity(item[part])}</dd>
            </div>
          ))}
        </dl>
        {Number(heldOut) > 0 ? (
          <p className="rec-quiet">
            {t(
              heldOutCounted
                ? "item.stock.heldOutCounted"
                : "item.stock.heldOut",
              { heldOut: formatQuantity(heldOut) },
            )}
          </p>
        ) : null}
        {item.availability === "ok" ? null : (
          <p className="rec-quiet">
            {t(`stockRule.${item.availability}`, {
              count: LOW_STOCK_THRESHOLD,
            })}
          </p>
        )}
      </div>
    </Fold>
  );
}
