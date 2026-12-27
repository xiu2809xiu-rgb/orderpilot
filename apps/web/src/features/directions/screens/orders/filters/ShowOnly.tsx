import { useTranslation } from "react-i18next";
import type { OrdersQuery } from "../ordersQuery";
import { ToggleChip } from "./ToggleChip";

/** The yes or no filters, the most asked for first. Each key is also its words' own. */
const FLAGS = [
  "overdue",
  "exceptions",
  "stock",
  "toConfirm",
  "open",
] as const satisfies readonly (keyof OrdersQuery)[];

/** The filters a person switches on and off. Several at once show the orders that meet them all. */
export function ShowOnly({
  query,
  onChange,
}: {
  query: OrdersQuery;
  onChange: (patch: Partial<OrdersQuery>) => void;
}) {
  const { t } = useTranslation("directions-orders");
  return (
    <fieldset className="space-y-2">
      <legend className="fs-14 font-medium">{t("filters.showOnly")}</legend>
      <div className="flex flex-wrap gap-2">
        {FLAGS.map((flag) => (
          <ToggleChip
            key={flag}
            pressed={query[flag]}
            onPressedChange={(on) => {
              onChange({ [flag]: on });
            }}
          >
            {t(`filters.${flag}`)}
          </ToggleChip>
        ))}
      </div>
    </fieldset>
  );
}
