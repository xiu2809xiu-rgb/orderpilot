import { ChevronLeft, ChevronRight } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { clampPage, pageCount } from "@/lib/paging";
import { SelectMenu } from "../SelectMenu";

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  pageSizes: readonly number[];
  onPage: (page: number) => void;
  onPageSize: (pageSize: number) => void;
  /** Says nothing about the count: the rows have not arrived, or could not. */
  quiet?: boolean;
  /**
   * The first rows are on their way, so nobody knows how long the list above
   * is: the foot keeps its room and comes with them (`.dx-late`, motion.css).
   */
  held?: boolean;
}

/** Page buttons, the page size, and a spoken "Showing 1 to 10 of 42". */
export function Pagination({
  page,
  pageSize,
  total,
  pageSizes,
  onPage,
  onPageSize,
  quiet = false,
  held = false,
}: PaginationProps) {
  const { t } = useTranslation("components");
  const sizeId = useId();
  const pages = pageCount(total, pageSize);
  // A page past the end is shown as the last one: the screens open that page,
  // and until they do this never says "Page 99 of 5" or a range that ends
  // before it starts.
  const shown = clampPage(page, total, pageSize);
  const from = total === 0 ? 0 : (shown - 1) * pageSize + 1;
  const to = Math.min(total, shown * pageSize);

  return (
    <div className="dt-foot dx-late" data-held={held ? "" : undefined}>
      <p role="status" className="text-muted-foreground" data-numeric>
        {quiet
          ? ""
          : total === 0
            ? t("table.rangeNone")
            : t("table.range", { from, to, total })}
      </p>
      <div className="flex flex-wrap items-center gap-s2" inert={held}>
        <div className="flex items-center gap-2">
          <label htmlFor={sizeId} className="text-muted-foreground">
            {t("table.pageSize")}
          </label>
          <SelectMenu
            id={sizeId}
            size="sm"
            className="w-auto"
            value={String(pageSize)}
            options={pageSizes.map((size) => ({
              value: String(size),
              label: String(size),
            }))}
            onChange={(size) => {
              onPageSize(Number(size));
            }}
          />
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon-sm"
            className="pointer-coarse:size-11"
            aria-label={t("table.previous")}
            disabled={shown <= 1}
            onClick={() => {
              onPage(shown - 1);
            }}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <span data-numeric>{t("table.page", { page: shown, pages })}</span>
          <Button
            variant="outline"
            size="icon-sm"
            className="pointer-coarse:size-11"
            aria-label={t("table.next")}
            disabled={shown >= pages}
            onClick={() => {
              onPage(shown + 1);
            }}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  );
}
