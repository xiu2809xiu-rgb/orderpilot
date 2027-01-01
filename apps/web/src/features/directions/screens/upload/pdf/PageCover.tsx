import { useTranslation } from "react-i18next";

/**
 * Stands over the frame of a page while it is drawn. Which page is coming it
 * says to a screen reader alone: words that a person sees for a moment, at the
 * first page and at every turn, would only flicker.
 */
export function PageCover({
  page,
  news,
}: {
  page: number;
  /** Read out: nothing else on the screen has said so. */
  news: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  return (
    <div
      role={news ? "status" : undefined}
      className="dx-pdf-sheet dx-pdf-skeleton dx-shimmer rounded-(--radius-control)"
    >
      <span className="sr-only">{t("pageView.drawing", { page })}</span>
    </div>
  );
}
