import { FlaskConical } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useDemoMode } from "./useDemoMode";

/**
 * "Synthetic demo data", once, as the last line of every signed-in page while
 * demo mode is on. It sits in the page's own scroll, after the content, so it
 * can never cover the last row or card, and it takes the page's left edge from
 * the gutter. It is quiet: small muted text. While a part of the page is still
 * a grey block, nobody knows where the page ends, so the line is not seen until
 * then (`.dx-late`, styles/motion.css).
 */
export function DemoMark() {
  const { t } = useTranslation("components");
  const demo = useDemoMode();
  if (!demo) return null;
  return (
    <p
      data-testid="demo-mark"
      title={t("badges.syntheticHint")}
      className="dx-late fs-12 flex items-center gap-1.5 pt-6 text-muted-foreground print:hidden"
    >
      <FlaskConical className="size-3" aria-hidden="true" />
      {t("badges.synthetic")}
    </p>
  );
}
