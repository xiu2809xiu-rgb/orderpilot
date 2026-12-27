import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";

const MARKS = Array.from({ length: 9 }, (_, index) => index);

/** The line of nine steps and the details under it, before the order's own have come: the same room, so nothing moves. */
export function StepLineSkeleton() {
  const { t } = useTranslation("directions-orders");
  return (
    <div role="status" className="pk-steps">
      <span className="sr-only">{t("peek.stepsLoading")}</span>
      <div className="pk-line" aria-hidden="true">
        {MARKS.map((mark) => (
          <div key={mark} className="pk-step">
            <Skeleton className="size-6 rounded-full" />
          </div>
        ))}
      </div>
      <div className="pk-detail space-y-2" aria-hidden="true">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-56 max-w-full" />
      </div>
    </div>
  );
}
