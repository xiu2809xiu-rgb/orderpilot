import { useTranslation } from "react-i18next";
import { StandIn } from "@/components/common/StandIn";
import { WordBlock } from "@/components/common/WordBlock";
import type { DocumentsFields200Data } from "@/lib/api/generated/model";
import { HowRead } from "./HowRead";
import { ReaderNotes } from "./ReaderNotes";
import type { ReadCounts } from "./readSentence";
import type { Progress } from "./reviewState";
import { useHasChanged } from "./useHasChanged";

/**
 * The head of a document whose fields were read, in two lines, so that the page
 * comes first: how many fields were found and how many are to check first, and
 * that nothing is confirmed. What the reader noted stands under them when there
 * is anything, and how the document was read is one press away (ADR 0132). While
 * the fields are on their way grey blocks keep the place of what is not known
 * yet. What it can say of the decisions is as long each time, so the page under
 * it moves only when the reader noted something. It says only that the document
 * is not confirmed when the fields could not be had, as it does not know then
 * what somebody has decided, and always to a role that may not decide, as the
 * decisions are not theirs. It is read out when the fields come, and not again
 * at each decision, which says for itself what it did and what is left.
 */
export function FieldsHead({
  counts,
  sheet,
  result,
  progress,
  can,
  waiting,
}: {
  counts: ReadCounts;
  sheet: boolean;
  result: DocumentsFields200Data | undefined;
  /** What is decided and what is left. Null while there are no fields. */
  progress: Progress | null;
  /** Whether the person may decide. */
  can: boolean;
  /** The fields are asked for the first time, and have not come. */
  waiting: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const found = result?.fields.filter((field) => field.value !== null).length;
  const changed = useHasChanged(
    progress && `${String(progress.toCheck)} ${String(progress.begun)}`,
  );
  const state =
    !can || !progress
      ? "found.notConfirmedDocument"
      : progress.begun
        ? "found.notConfirmedSome"
        : "found.notConfirmed";
  return (
    <div data-slot="fields-head" className="flex flex-col gap-s2">
      <div
        role="status"
        aria-live={changed ? "off" : undefined}
        className="flex flex-col gap-0.5"
      >
        {progress ? (
          <p className="fs-16 font-medium">
            {t("found.foundCount", { count: found })}{" "}
            {progress.toCheck > 0
              ? t("found.checkCount", { count: progress.toCheck })
              : t("found.nothingToCheck")}
          </p>
        ) : waiting ? (
          <div className="fs-16">
            <WordBlock still className="w-60" />
          </div>
        ) : null}
        <div className="fs-14 text-muted-foreground">
          {waiting && can ? (
            <StandIn>{t("found.notConfirmed")}</StandIn>
          ) : (
            t(state)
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
