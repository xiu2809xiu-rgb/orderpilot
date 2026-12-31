import { useTranslation } from "react-i18next";
import { StandIn } from "@/components/common/StandIn";
import { WordBlock } from "@/components/common/WordBlock";
import type { DocumentsFields200Data } from "@/lib/api/generated/model";
import type { FoundField } from "./foundFields";
import { HowRead } from "./HowRead";
import { ReaderNotes } from "./ReaderNotes";
import type { ReadCounts } from "./readSentence";

/** Fields with a value are the ones found; the ones to check first are the uncertain ones nobody has decided yet, found or not. */
export function countFields(fields: readonly FoundField[]) {
  return {
    found: fields.filter((field) => field.value !== null).length,
    toCheck: fields.filter(
      (field) => field.uncertain && field.review.status === "PENDING",
    ).length,
  };
}

/**
 * The head of a document whose fields were read, in two lines, so that the page
 * comes first: how many fields were found and how many are to check first, and
 * that nothing is confirmed. What the reader noted stands under them when there
 * is anything, and how the document was read is one press away (ADR 0132). While
 * the fields are on their way grey blocks keep the place of what is not known
 * yet: the page under it stays where it is. When they could not be had, it does
 * not know what somebody has decided, and says only that the document is not
 * confirmed.
 */
export function FieldsHead({
  counts,
  sheet,
  result,
  waiting,
}: {
  counts: ReadCounts;
  sheet: boolean;
  result: DocumentsFields200Data | undefined;
  /** The fields are asked for the first time, and have not come. */
  waiting: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const tally = result ? countFields(result.fields) : null;
  return (
    <div data-slot="fields-head" className="flex flex-col gap-s2">
      <div role="status" className="flex flex-col gap-0.5">
        {tally ? (
          <p className="fs-16 font-medium">
            {t("found.foundCount", { count: tally.found })}{" "}
            {tally.toCheck > 0
              ? t("found.checkCount", { count: tally.toCheck })
              : t("found.nothingToCheck")}
          </p>
        ) : waiting ? (
          <div className="fs-16">
            <WordBlock still className="w-60" />
          </div>
        ) : null}
        <div className="fs-14 text-muted-foreground">
          {result ? (
            t(
              result.fields.some((field) => field.review.status !== "PENDING")
                ? "found.notConfirmedSome"
                : "found.notConfirmed",
            )
          ) : waiting ? (
            <StandIn>{t("found.notConfirmed")}</StandIn>
          ) : (
            t("found.notConfirmedDocument")
          )}
        </div>
      </div>
      <ReaderNotes
        hidden={counts.hidden}
        sheet={sheet}
        warnings={result?.warnings}
      />
      <HowRead
        counts={counts}
        sheet={sheet}
        reader={result?.reader}
        waiting={waiting}
      />
    </div>
  );
}
