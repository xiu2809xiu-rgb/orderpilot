import { useTranslation } from "react-i18next";

/** A cell of a column that the header already says is hidden: a dash, said as "Hidden" to a screen reader. */
export function QuietDash() {
  const { t } = useTranslation("components");
  return (
    <span className="text-muted-foreground">
      <span aria-hidden="true">-</span>
      <span className="sr-only">{t("masked.cell")}</span>
    </span>
  );
}
