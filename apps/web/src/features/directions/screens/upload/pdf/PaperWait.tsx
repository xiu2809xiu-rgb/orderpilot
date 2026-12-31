import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { BESIDE } from "./paper";

/** The shape of an A4 page, for the moment before the server has said what shape this one is. */
const A4 = "595.28 / 841.89";

/**
 * The place of a paper while its pages are on their way: the row of its
 * controls, the rail when it is known to have more than one page, and an A4
 * page. So little moves when they come.
 */
export function PaperWait({ page, total }: { page: number; total: number }) {
  const { t } = useTranslation("directions-intake");
  const beside = useMediaQuery(BESIDE);
  return (
    <>
      <Skeleton className="h-8 w-24 pointer-coarse:h-11" />
      <div className="flex">
        {total > 1 && beside ? <div className="w-18 shrink-0" /> : null}
        <Skeleton
          role="status"
          aria-label={t("pageView.drawing", { page })}
          style={{ aspectRatio: A4 }}
          className="w-full"
        />
      </div>
    </>
  );
}
