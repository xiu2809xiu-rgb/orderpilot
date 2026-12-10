import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/**
 * "Page 1 of 3", and Previous and Next for a document of more than one page.
 * At either end the button is aria-disabled and does nothing, instead of
 * disabled: a disabled button drops focus, and a person pressing Next with the
 * keyboard on the last page would lose their place.
 */
export function PageControls({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const { t } = useTranslation("directions-intake");
  const atStart = page <= 1;
  const atEnd = page >= total;
  return (
    <div className="flex flex-wrap items-center gap-s2">
      {total > 1 ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-disabled={atStart}
          onClick={() => {
            if (!atStart) onPage(page - 1);
          }}
          className="pointer-coarse:h-11 aria-disabled:opacity-50"
        >
          <ChevronLeft aria-hidden="true" />
          {t("pageView.previous")}
        </Button>
      ) : null}
      <p role="status" className="fs-14 numeral text-muted-foreground">
        {t("pageView.status", { page, total })}
      </p>
      {total > 1 ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-disabled={atEnd}
          onClick={() => {
            if (!atEnd) onPage(page + 1);
          }}
          className="pointer-coarse:h-11 aria-disabled:opacity-50"
        >
          {t("pageView.next")}
          <ChevronRight aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}
