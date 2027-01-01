import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** The shape of an A4 page, for the moment before the server has said what shape this one is. */
const A4 = "595.28 / 841.89";

/**
 * The place of a paper while its pages are on their way: the row of its
 * controls, an A4 page, and the small pages beside or under it when it is known
 * to have more than one. So little moves when they come. That a page is being
 * drawn is read out once, by the page's own cover.
 */
export function PaperWait({
  page,
  total,
  beside,
}: {
  page: number;
  total: number;
  /** The small pages have room beside the page. */
  beside: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  return (
    <>
      <Skeleton className="h-(--tools) w-24" />
      <div className={cn("flex", !beside && "flex-col gap-s2")}>
        {total > 1 && beside ? <div className="w-18 shrink-0" /> : null}
        <Skeleton
          role="img"
          aria-label={t("pageView.drawing", { page })}
          style={{ aspectRatio: A4 }}
          className="dx-paper-wait w-full"
        />
        {total > 1 && !beside ? (
          // As tall as the row: a small page over the line of its number.
          <div className="flex w-14 flex-col gap-1">
            <div style={{ aspectRatio: A4 }} />
            <span className="fs-12">{"\u200b"}</span>
          </div>
        ) : null}
      </div>
    </>
  );
}
