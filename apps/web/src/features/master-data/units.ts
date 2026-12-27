import type { TFunction } from "i18next";
import { formatQuantity } from "@/lib/format";

/** "1,234 units" from "1234.00", and "1 unit" from "1". */
export function units(t: TFunction, quantity: string): string {
  return t("units", {
    count: Number(quantity),
    amount: formatQuantity(quantity),
  });
}
