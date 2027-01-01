import { useTranslation } from "react-i18next";
import {
  LinesFooter,
  LinesGrid,
  type LineTotals,
  type PriceMask,
} from "@/components/lines-grid";
import { LineContext } from "./LineContext";
import type { OrderForm } from "./orderFormValues";
import { searchItems } from "./orderSearches";
import { useLineColumns } from "./useLineColumns";

/**
 * The lines of an order's form: the grid, its totals with a word on what the
 * figures mean, and beside each item its stock and the price last agreed.
 */
export function OrderLines({
  form,
  priceMask,
  locked,
  readOnly = false,
  paused = false,
}: {
  form: OrderForm;
  /** Set for a role that may not see prices. */
  priceMask: PriceMask | null;
  /** Nothing in the lines can be changed now. */
  locked: boolean;
  /** Nobody can type in this form at all, so it says nothing about prices. */
  readOnly?: boolean;
  /** The lines are history, so nothing about them is asked. */
  paused?: boolean;
}) {
  const { t } = useTranslation("orders");
  const columns = useLineColumns();
  const priceMasked = priceMask !== null;
  return (
    <>
      <LinesGrid
        label={t("form.lines.tableLabel")}
        columns={columns}
        searchItems={searchItems}
        readOnly={locked}
        priceMask={priceMask}
        itemPrice="reference"
        itemDescription="own"
        footer={(totals: LineTotals) => (
          <div className="space-y-s1">
            <LinesFooter totals={totals} />
            <p className="measure text-xs text-muted-foreground">
              {t("form.lines.hint")}
              {readOnly || priceMasked ? null : (
                <> {t("form.lines.priceHint")}</>
              )}
            </p>
          </div>
        )}
      />
      <LineContext
        form={form}
        priceMasked={priceMasked}
        paused={paused}
        editable={!locked}
      />
    </>
  );
}
