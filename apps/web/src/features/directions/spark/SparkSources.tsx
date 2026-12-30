import { useTranslation } from "react-i18next";
import type { SparkSource } from "@orderpilot/shared";
import { SparkSourceChips } from "./SparkSourceChips";

/**
 * What an answer is based on, in two groups: the pages of the help guide, and
 * the records that the tools looked at. They come from the server's record of
 * the tools' results, never from Spark's words, so nothing the model writes can
 * add a link.
 */
export function SparkSources({ sources }: { sources: readonly SparkSource[] }) {
  const { t } = useTranslation("directions-spark");
  const guide = sources.filter(({ kind }) => kind === "help");
  const records = sources.filter(({ kind }) => kind !== "help");
  return (
    <>
      {guide.length > 0 ? (
        <SparkSourceChips title={t("answer.guide")} sources={guide} />
      ) : null}
      {records.length > 0 ? (
        <SparkSourceChips title={t("answer.sources")} sources={records} />
      ) : null}
    </>
  );
}
