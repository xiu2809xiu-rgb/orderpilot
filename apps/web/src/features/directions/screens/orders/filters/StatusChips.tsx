import { useTranslation } from "react-i18next";
import {
  statusCodes,
  statusesOfStage,
  toggleStatus,
  type OrdersQuery,
} from "../ordersQuery";
import { ToggleChip } from "./ToggleChip";

/**
 * Several statuses at once: one chip for each status the lifecycle has, in its
 * order. Each press adds or takes off that status, and the address keeps them
 * as a comma list, which the Stage and status list still reads (a whole stage
 * is still one choice there).
 */
export function StatusChips({
  query,
  onChange,
}: {
  query: OrdersQuery;
  onChange: (patch: Partial<OrdersQuery>) => void;
}) {
  const { t } = useTranslation("directions-orders");
  const chosen = statusCodes(query.status);
  return (
    <fieldset className="space-y-2">
      <legend className="fs-14 font-medium">{t("filters.statuses")}</legend>
      <div className="flex flex-wrap gap-2">
        {statusesOfStage("all").map((code) => (
          <ToggleChip
            key={code}
            pressed={chosen.includes(code)}
            onPressedChange={() => {
              onChange(toggleStatus(query.status, code));
            }}
          >
            {t(`list.statuses.${code}`, { defaultValue: code })}
          </ToggleChip>
        ))}
      </div>
    </fieldset>
  );
}
