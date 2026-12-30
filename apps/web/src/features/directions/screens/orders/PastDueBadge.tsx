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
 * would read as an alert where there is none. When only samples are late, the
 * pill says that they are samples. `count` is over every loaded
 * order, not the filtered view, so a click also clears the other filters
 * (the caller's job, since only it has them): otherwise "7 past due" could
 * open a view of 2, or none, under a filter already on. `pressed` says
 * whether the one the pill sets is on now, from wherever it was set, so the
 * button reads correctly if that happens to be the toolbar's own Past due
 * switch instead.
 */
export function PastDueBadge({
  count,
  samples = 0,
  pressed,
  onToggle,
}: {
  /** The stored orders that are late. */
  count: number | undefined;
  /** The samples that are late. */
  samples?: number;
  pressed: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation("directions-orders");
  if (!count && samples === 0) return null;
  const words = count
    ? { label: t("pastDue", { count }), action: t("pastDueAction", { count }) }
    : {
        label: t("pastDueSamples", { count: samples }),
        action: t("pastDueSamplesAction", { count: samples }),
      };
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={words.action}
      className={cn(
        badgeVariants({ variant: "destructive", radius: "full" }),
        "cursor-pointer pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring hover:opacity-85",
      )}
      style={{ borderRadius: "var(--radius-pill)" }}
      onClick={onToggle}
    >
      <TriangleAlert aria-hidden="true" />
      {words.label}
    </button>
  );
}
