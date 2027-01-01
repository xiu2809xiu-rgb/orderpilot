import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import "@/components/common/page-header.css";
import "./record.css";

/** Where the pages of the kinds of record differ: what most records of a kind have. */
export interface RecordShape {
  /** A line under the name. */
  line?: boolean;
  /** A badge beside the name that says how it stands. */
  state?: boolean;
  /** How many buttons it has of its own. */
  buttons?: number;
  /** The lines that the sentence of its first card takes on a phone. */
  sentence: 1 | 2;
  /** The lines that the note under that sentence takes on a phone, 0 for none. */
  note: 0 | 1 | 2;
  /** What stands under the other figure of that card. */
  under?: "bar" | "note";
  /** The rows of its list. */
  rows: number;
  /** How many lines are folded at its foot. */
  folds: number;
}

/** One line of words, or on a phone, where there is less room, two. */
function Words({
  lines,
  className,
  second,
}: {
  lines: 1 | 2;
  className: string;
  second: string;
}) {
  return (
    <div className="flex flex-col">
      <Skeleton className={className} />
      {lines === 2 ? (
        <Skeleton className={cn(className, second, "sm:hidden")} />
      ) : null}
    </div>
  );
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
export function RecordSkeleton({
  line,
  state,
  buttons = 0,
  sentence,
  note,
  under,
  rows,
  folds,
}: RecordShape) {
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
          {state ? <Skeleton className="h-6 w-28" /> : null}
          <Skeleton className="h-6 w-44" />
        </div>
        {line ? (
          <div className="dx-page-intro">
            <Skeleton className="h-5 w-44" />
          </div>
        ) : null}
        {buttons > 0 ? (
          <div className="dx-page-actions">
            {Array.from({ length: buttons }, (_, index) => (
              <Skeleton key={index} className="h-9 w-32 pointer-coarse:h-11" />
            ))}
          </div>
        ) : null}
      </div>
      <div className="rec-lead dx-card" aria-hidden="true">
        <div className="rec-lead-words">
          <Words lines={sentence} className="my-0.5 h-7.5 w-52" second="w-32" />
          {note === 0 ? null : (
            <div className="mt-1.5">
              <Words
                lines={note}
                className="my-0.5 h-5 w-96 max-w-full"
                second="w-44"
              />
            </div>
          )}
        </div>
        <div className="rec-side">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="mt-1 h-6 w-48" />
          {under === "bar" ? <Skeleton className="mt-3 h-1.5" /> : null}
          {under === "note" ? (
            <Skeleton className="mt-1 mb-0.5 h-4 w-56 max-w-full" />
          ) : null}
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
        {Array.from({ length: rows }, (_, index) => (
          <Row key={index} />
        ))}
      </div>
      <div className="rec-folds" aria-hidden="true">
        {Array.from({ length: folds }, (_, index) => (
          <div
            key={index}
            className="flex h-12.25 items-center border-b border-border"
          >
            <Skeleton className="h-5 w-44" />
          </div>
        ))}
      </div>
    </div>
  );
}
