import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/**
 * "Page 1 of 3", and Previous and Next for a document of more than one page.
 * At either end the button is aria-disabled and does nothing, instead of
 * disabled: a disabled button drops focus, and a person pressing Next with the
 * keyboard on the last page would lose their place. On a phone the two leave:
 * the row has no room for them beside the zoom, and the small pages stand right
 * under the page there. Which page it is is read out when it changes, for the
 * focus stays on the button, unless the person has heard it already.
 */
export function PageControls({
  page,
  total,
  onPage,
  quiet = false,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
  /** What turned to this page has said so itself. */
  quiet?: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const atStart = page <= 1;
  const atEnd = page >= total;
  return (
    <div className="flex min-w-0 items-center gap-s1">
      <p
        role="status"
        aria-live={quiet ? "off" : undefined}
        className="fs-14 numeral text-muted-foreground"
      >
        {t("pageView.status", { page, total })}
      </p>
      {total > 1 ? (
        <div className="flex max-sm:hidden">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("pageView.previous")}
            aria-disabled={atStart}
            onClick={() => {
              if (!atStart) onPage(page - 1);
            }}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t("pageView.next")}
            aria-disabled={atEnd}
            onClick={() => {
              if (!atEnd) onPage(page + 1);
            }}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </div>
  );
}
