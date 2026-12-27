import { useTranslation } from "react-i18next";
import { StatusBadge } from "@/components/common";

/** "5 days late", in red and with its own icon. */
export function DaysLate({ days }: { days: number }) {
  const { t } = useTranslation("master-data");
  return (
    <StatusBadge tone="danger">
      {t("table.daysLate", { count: days })}
    </StatusBadge>
  );
}
