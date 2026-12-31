import { useTranslation } from "react-i18next";
import { WordBlock } from "@/components/common/WordBlock";
import { Fold } from "@/components/parts/Fold";
import type { DocumentsFields200Data } from "@/lib/api/generated/model";
import { readSentence, type ReadCounts } from "./readSentence";

/**
 * How a document was read, behind one quiet line: how much text there was, who
 * read the fields, and that the confidence beside each field is not a measured
 * accuracy. It says nothing a person needs before they start, and all that they
 * need when they doubt a value.
 */
export function HowRead({
  counts,
  sheet,
  reader,
  waiting,
}: {
  counts: ReadCounts;
  sheet: boolean;
  /** Undefined while the fields are on their way, and when they could not be had. */
  reader: DocumentsFields200Data["reader"] | undefined;
  waiting: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  return (
    <Fold summary={t("found.how")}>
      <div className="fs-14 measure mt-s1 flex flex-col gap-0.5 text-muted-foreground">
        <p>{readSentence(counts, sheet, t)}</p>
        {reader ? (
          <p>
            {t("found.reader", {
              reader: reader.mock
                ? t("found.readerMock")
                : t("found.readerModel", { model: reader.model }),
            })}
          </p>
        ) : waiting ? (
          <div>
            <WordBlock still className="w-52" />
          </div>
        ) : null}
        {reader || waiting ? <p>{t("found.confidenceNote")}</p> : null}
      </div>
    </Fold>
  );
}
