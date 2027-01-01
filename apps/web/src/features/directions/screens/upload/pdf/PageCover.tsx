import { useTranslation } from "react-i18next";

/** Stands over the frame of a page while it is drawn, and says which page is coming. */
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
      className="dx-pdf-sheet dx-pdf-skeleton dx-shimmer grid place-items-center rounded-(--radius-control)"
    >
      <span className="fs-14">{t("pageView.drawing", { page })}</span>
    </div>
  );
}
