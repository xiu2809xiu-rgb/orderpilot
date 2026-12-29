import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";

// Area 1's panel, a chunk of its own: the order page's first load does not grow.
const MessagesTab = lazy(() => import("@/features/drafts/MessagesTab"));

export function MessagesPanel({ orderNo }: { orderNo: string }) {
  const { t } = useTranslation("directions-orders");
  return (
    <Suspense
      fallback={
        <div aria-busy="true">
          <p role="status" className="sr-only">
            {t("order.messages.loading")}
          </p>
          <Skeleton className="h-32" />
        </div>
      }
    >
      <MessagesTab orderNo={orderNo} />
    </Suspense>
  );
}
