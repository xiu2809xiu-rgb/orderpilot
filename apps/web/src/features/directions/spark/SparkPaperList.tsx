import { useId } from "react";
import { useTranslation } from "react-i18next";
import type { PaperList } from "./foundPapers";
import { searchWords } from "./searchWords";
import { SparkPaperRow } from "./SparkPaperRow";

/**
 * The papers that one search found, as the server recorded them (ADR 0133).
 * After more than one search, what this one was for stands above its papers.
 * What only comes close stands under a line that says so. Both are the app's
 * own words, whatever the answer above claims.
 */
export function SparkPaperList({ list }: { list: PaperList }) {
  const { t } = useTranslation(["directions-spark", "documents"]);
  const { searchedBy, close, papers } = list;
  const id = useId();
  const [searched, onlyClose] = [`${id}-searched`, `${id}-close`];
  const named = [
    ...(searchedBy === undefined ? [] : [searched]),
    ...(close ? [onlyClose] : []),
  ].join(" ");
  return (
    <div className="flex flex-col gap-2">
      {searchedBy === undefined ? null : (
        <p
          id={searched}
          className="fs-12 font-medium text-muted-foreground [overflow-wrap:anywhere]"
        >
          {searchWords(t, searchedBy)}
        </p>
      )}
      {close ? (
        <p id={onlyClose} className="fs-14 text-foreground">
          {t("found.close", { count: papers.length })}
        </p>
      ) : null}
      <ul
        {...(named === ""
          ? { "aria-label": t("found.label") }
          : { "aria-labelledby": named })}
      >
        {papers.map((paper) => (
          <SparkPaperRow key={paper.id} paper={paper} />
        ))}
      </ul>
    </div>
  );
}
