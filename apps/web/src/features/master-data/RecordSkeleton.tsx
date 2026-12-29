import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import "@/components/common/page-header.css";
import "./record.css";

/** The rows a record's list is drawn with while it loads. */
const ROWS = 3;

/** What one kind of record has that another has not. */
export interface RecordShape {
  /** A line under the name. */
  line?: boolean;
  /** A button of its own. */
  button?: boolean;
  /** How many lines are folded at its foot. */
  folds: number;
}

/** One row of the record's list. A table is still while it loads, like every other. */
function Row() {
  return (
    <div className="flex h-10 items-center justify-between gap-s3 border-t border-border px-6 max-md:h-18 pointer-coarse:h-11 max-md:pointer-coarse:h-18">
      <div className="flex flex-col gap-2">
        <Skeleton still className="h-5 w-18" />
        <Skeleton still className="h-5 w-36 md:hidden" />
      </div>
      <Skeleton still className="h-5 w-40 max-md:hidden" />
      <Skeleton still className="h-5 w-24" />
    </div>
  );
}

/**
 * A record's page while it loads, in the page's own frames: the way back, the
 * name with its badges, what matters now, the one list, and the folded lines.
 * What comes takes the place of the block that stood for it.
 */
export function RecordSkeleton({ line, button, folds }: RecordShape) {
  const { t } = useTranslation("components");
  return (
    <div role="status" aria-busy="true" className="dx-sheet dx-page rec-sheet">
      <span className="sr-only">{t("states.loading")}</span>
      <div
        className="dx-back flex h-8 items-center pointer-coarse:h-11"
        aria-hidden="true"
      >
        <Skeleton className="h-5 w-24" />
      </div>
      <div className="dx-page-head ph-head" aria-hidden="true">
        <div className="ph-title">
          <Skeleton className="h-8 w-72 max-w-full" />
          <Skeleton className="h-6 w-20 pointer-coarse:h-11" />
          <Skeleton className="h-6 w-44" />
        </div>
        {line ? (
          <div className="dx-page-intro">
            <Skeleton className="h-5 w-44" />
          </div>
        ) : null}
        {button ? (
          <div className="dx-page-actions">
            <Skeleton className="h-9 w-32 pointer-coarse:h-11" />
          </div>
        ) : null}
      </div>
      <div className="rec-lead dx-card" aria-hidden="true">
        <div className="rec-lead-words">
          <Skeleton className="h-8.5 w-52" />
          <Skeleton className="mt-1.5 h-6 w-96 max-w-full" />
        </div>
        <div className="rec-side">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="mt-1 h-6 w-48" />
        </div>
      </div>
      <div className="rec-list dx-card overflow-hidden" aria-hidden="true">
        <div className="dx-section-head">
          <Skeleton className="h-4.5 w-24" />
        </div>
        <div className="flex h-9 items-center justify-between px-6">
          <Skeleton still className="h-4 w-12" />
          <Skeleton still className="h-4 w-12" />
        </div>
        {Array.from({ length: ROWS }, (_, index) => (
          <Row key={index} />
        ))}
      </div>
      <div className="rec-folds" aria-hidden="true">
        {Array.from({ length: folds }, (_, index) => (
          <div
            key={index}
            className="flex h-12 items-center border-b border-border"
          >
            <Skeleton className="h-5 w-44" />
          </div>
        ))}
      </div>
    </div>
  );
}
