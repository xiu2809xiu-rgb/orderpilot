import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The shape of the large thing of a part while it loads: a sentence, its facts
 * and a button. Each bar lies in the box the words will have (the zero-width
 * space gives the box its line), so nothing moves when they come.
 */
export function LeadBones() {
  const { t } = useTranslation("components");
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{t("states.loading")}</span>
      <div aria-hidden="true">
        <div className="home-lead">
          {"\u200b"}
          <Skeleton className="inline-block h-6 w-3/4 max-w-xl align-middle" />
        </div>
        <div className="home-facts">
          {"\u200b"}
          <Skeleton className="h-4 w-1/2 max-w-xs" />
        </div>
        <Skeleton className="mt-4 h-10 w-36 pointer-coarse:h-11" />
      </div>
    </div>
  );
}

/** The shape of a few short lines while they load. The part's lead has said it is loading. */
export function LineBones({ rows = 4 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="home-line">
          <div className="home-line-title">
            {"\u200b"}
            <Skeleton
              still
              className="inline-block h-4 w-1/2 max-w-sm align-middle"
            />
          </div>
        </div>
      ))}
    </div>
  );
}
