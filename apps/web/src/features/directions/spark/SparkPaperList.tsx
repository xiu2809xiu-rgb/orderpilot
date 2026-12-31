import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { FoundPaper } from "./foundPapers";
import { SparkPaperRow } from "./SparkPaperRow";

/**
 * The papers that a search found, as the server recorded them (ADR 0133). What
 * matches comes first. What only comes close stands under a line that says so,
 * whatever the answer above claims.
 */
export function SparkPaperList({ papers }: { papers: readonly FoundPaper[] }) {
  const { t } = useTranslation("directions-spark");
  const closeWords = useId();
  const rowsOf = (close: boolean) =>
    papers
      .filter(({ found }) => found.close === close)
      .map((paper) => <SparkPaperRow key={paper.id} paper={paper} />);
  const exact = rowsOf(false);
  const near = rowsOf(true);
  return (
    <>
      {exact.length > 0 ? <ul aria-label={t("found.label")}>{exact}</ul> : null}
      {near.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p id={closeWords} className="fs-14 text-foreground">
            {t("found.close", { count: near.length })}
          </p>
          <ul aria-labelledby={closeWords}>{near}</ul>
        </div>
      ) : null}
    </>
  );
}
