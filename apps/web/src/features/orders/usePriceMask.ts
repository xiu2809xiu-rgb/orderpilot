import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { PriceMask } from "@/components/lines-grid";

/** Why the prices of an order's lines are hidden, and who may see them; null for a role that may. */
export function usePriceMask(priceMasked: boolean): PriceMask | null {
  const { t } = useTranslation("orders");
  return useMemo<PriceMask | null>(
    () =>
      priceMasked
        ? { reason: "price", visibleTo: t("form.lines.visibleTo") }
        : null,
    [priceMasked, t],
  );
}
