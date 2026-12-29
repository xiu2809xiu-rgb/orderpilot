import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";

/** The card of a document while it is looked up, after a reload or from a link: its name, its size and how far it is. */
export function ReadingSkeleton() {
  const { t } = useTranslation("directions-intake");
  return (
    <div role="status" aria-busy="true" className="dx-card dx-card-work">
      <span className="sr-only">{t("wait.looking")}</span>
      <div aria-hidden="true">
        <div className="dx-section-head">
          <Skeleton className="h-6 w-56 max-w-full" />
        </div>
        <div className="dx-section-body flex flex-col gap-4">
          <Skeleton className="h-5 w-64 max-w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </div>
  );
}
