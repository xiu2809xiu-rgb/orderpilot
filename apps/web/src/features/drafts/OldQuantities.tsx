import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

/**
 * Says that the quantities in an open request are not the ones of today, and
 * what today's are. Our stock has moved, the PO was revised, or the person has
 * put in a number of their own: only they know which, so nothing is held back.
 */
export function OldQuantities({ lines }: { lines: readonly string[] }) {
  const { t } = useTranslation("drafts");
  return (
    <div className="fs-14 flex items-start gap-2 rounded-md border border-warning/40 bg-warning-surface p-s2 text-foreground">
      <TriangleAlert
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-warning"
      />
      {lines.length === 0 ? (
        <p className="max-w-[72ch]">{t("oldQuantities.covered")}</p>
      ) : (
        <div className="max-w-[72ch] min-w-0 space-y-1">
          <p>{t("oldQuantities.changed")}</p>
          <ul className="space-y-1">
            {lines.map((line) => (
              <li key={line} className="[overflow-wrap:anywhere]">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
