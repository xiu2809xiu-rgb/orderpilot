import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { pageCount } from "@/lib/paging";

/** Only when there is more than one page, and only the ways that lead somewhere. */
export function MessagesPager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const { t } = useTranslation("drafts");
  const pages = pageCount(total, pageSize);
  if (pages === 1 && page === 1) return null;
  return (
    <nav
      aria-label={t("pager.label")}
      className="fs-14 flex flex-wrap items-center gap-s2"
    >
      {page > 1 ? (
        <Button
          type="button"
          variant="outline"
          className="max-sm:min-h-11"
          onClick={() => {
            onPage(Math.min(page, pages + 1) - 1);
          }}
        >
          <ChevronLeft aria-hidden="true" />
          {t("pager.previous")}
        </Button>
      ) : null}
      <span className="text-muted-foreground">
        {t("pager.of", { page, pages })}
      </span>
      {page < pages ? (
        <Button
          type="button"
          variant="outline"
          className="max-sm:min-h-11"
          onClick={() => {
            onPage(page + 1);
          }}
        >
          {t("pager.next")}
          <ChevronRight aria-hidden="true" />
        </Button>
      ) : null}
    </nav>
  );
}
