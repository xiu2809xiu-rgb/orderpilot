import { useTranslation } from "react-i18next";
import { StatusBadge } from "@/components/common";

/** "2 late", in red. Nothing at all when none is, so that a list shows only what needs a look. */
export function LateCount({ count }: { count: number }) {
  const { t } = useTranslation("master-data");
  if (count === 0) return null;
  return <StatusBadge tone="danger">{t("table.late", { count })}</StatusBadge>;
}
