import { useTranslation } from "react-i18next";
import { WordBlock } from "@/components/common/WordBlock";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * The shape of the large thing of a part while it loads: a sentence, its facts
 * and a button. Each block lies in the box the words will have, so nothing
 * moves when they come. On a narrow page the words need more lines, and the
 * button takes the whole width.
 */
export function LeadBones({
  long = false,
  manyFacts = false,
  linked = false,
}: {
  /** The sentence takes two lines on a narrow page. */
  long?: boolean;
  /** So do its facts. */
  manyFacts?: boolean;
  /** One of the facts is a link, which has the height a finger needs. */
  linked?: boolean;
}) {
  const { t } = useTranslation("components");
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{t("states.loading")}</span>
      <div aria-hidden="true">
        <div className="home-lead">
          <WordBlock className="h-6 w-3/4 max-w-xl" />
        </div>
        {long ? (
          <div className="home-lead @2xl:hidden">
            <WordBlock className="h-6 w-1/2" />
          </div>
        ) : null}
        <div className="home-facts">
          <Skeleton
            className={cn(
              "my-1 h-4 w-3/5 max-w-xs",
              linked && "pointer-coarse:my-3.5",
            )}
          />
          {manyFacts ? (
            <Skeleton className="my-1 h-4 w-1/2 @2xl:hidden" />
          ) : null}
        </div>
        <Skeleton className="mt-4 h-10 w-full sm:w-36 pointer-coarse:h-11" />
      </div>
    </div>
  );
}

/**
 * The shape of a few short lines while they load, in the lines' own places: the
 * thing itself, when, and what tells it apart, beside one another or under one
 * another as the page has room. The part's lead has said that it is loading.
 */
export function LineBones({
  rows,
  entries = false,
  detail = false,
  more = false,
  className,
}: {
  rows: number;
  /** They are entries of the timeline, each with its dot. */
  entries?: boolean;
  /** Each has a sentence under it. */
  detail?: boolean;
  /** A link to the whole list follows them. */
  more?: boolean;
  className?: string;
}) {
  const entry = entries && "home-entry";
  return (
    <div aria-hidden="true" className={cn("home-lines", className)}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={cn("home-line", entry)}>
          <div className="home-line-title">
            <WordBlock still className="w-64 max-w-full" />
          </div>
          <div>
            <WordBlock still className="w-16" />
          </div>
          {detail ? (
            <div className="home-line-detail">
              <Skeleton still className="my-1 h-4 w-lg max-w-full" />
              <Skeleton still className="my-1 h-4 w-1/2 @2xl:hidden" />
            </div>
          ) : (
            <div>
              <WordBlock still className="w-28" />
            </div>
          )}
        </div>
      ))}
      {more ? (
        <div className={cn("home-more", entry)}>
          <div className="home-fact-link">
            <WordBlock still className="w-32" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
