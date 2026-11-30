import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { badgeVariants } from "@/components/kit/Badge";
import { cn } from "@/lib/utils";

/**
 * The past-due count, beside the title: a destructive pill, in the app's own
 * status colours, that a click turns into the Past due filter already on the
 * toolbar below. It replaces the plain words that used to sit in the one
 * line under the title. Nothing shows while the count is zero, or while the
 * list has not answered (`count` is undefined): a pill reading "0 past due"
 * would read as an alert where there is none.
 */
export function PastDueBadge({
  count,
  onFilter,
}: {
  count: number | undefined;
  onFilter: () => void;
}) {
  const { t } = useTranslation("directions-orders");
  if (!count) return null;
  return (
    <button
      type="button"
      className={cn(
        badgeVariants({ variant: "destructive", radius: "full" }),
        "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring hover:opacity-85",
      )}
      style={{ borderRadius: "var(--radius-pill)" }}
      onClick={onFilter}
    >
      <TriangleAlert aria-hidden="true" />
      {t("pastDue", { count })}
    </button>
  );
}
