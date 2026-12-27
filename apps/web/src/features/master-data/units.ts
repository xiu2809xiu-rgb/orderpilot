import type { TFunction } from "i18next";
import { formatQuantity } from "@/lib/format";

/** One line from its parts, without the ones that a role may not see. */
export const sayAll = (parts: readonly (string | null)[]): string =>
  parts.filter((part) => part !== null).join(", ");

/** "1,234 units" from "1234.00", and "1 unit" from "1". */
export function units(t: TFunction, quantity: string): string {
  return t("units", {
    count: Number(quantity),
    amount: formatQuantity(quantity),
  });
}
