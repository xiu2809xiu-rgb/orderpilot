import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import "./orders.css";

/**
 * The Orders screen's own shape while its chunk loads: the head, the row of
 * views, search and buttons, and the orders. It is announced once as loading.
 */
export function OrdersSkeleton() {
  const { t } = useTranslation("components");
  return (
    <div role="status" aria-busy="true" className="od-page flex flex-col gap-6">
      <span className="sr-only">{t("states.loading")}</span>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      <div className="od-top">
        <Skeleton className="h-10 w-full max-w-md" />
        <div className="od-toolbar">
          <Skeleton className="od-search h-9" />
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-20 max-md:w-9" />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        {Array.from({ length: 10 }, (_, index) => (
          <Skeleton still key={index} className="h-10 w-full" />
        ))}
      </div>
    </div>
  );
}
