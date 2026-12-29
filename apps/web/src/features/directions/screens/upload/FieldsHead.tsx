import { useTranslation } from "react-i18next";
import { StandIn } from "@/components/common/StandIn";
import { AlertDescription } from "@/components/kit/Alert";
import type {
  DocumentsFields200Data,
  DocumentsRead200Data,
} from "@/lib/api/generated/model";
import { ReadAlert } from "./ReadAlert";
import type { FoundField } from "./foundFields";
import { WaitingLine } from "./WaitingLine";

type Counts = NonNullable<DocumentsRead200Data["counts"]>;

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
 * The head of a document whose fields were read: what the text reading found,
 * how many fields were found and how many are to check first, who read them,
 * what the reader noted, and the two plain sentences that the confidence is
 * not a measured accuracy and that nothing is confirmed. While the fields are
 * on their way it says what is true of every document, and grey blocks keep the
 * place of the rest: the page under it stays where it is. When they could not
 * be had, it does not know what somebody has decided, and says only that the
 * document is not confirmed.
 */
export function FieldsHead({
  counts,
  sheet = false,
  canDecide = true,
  result,
  waiting = false,
}: {
  counts: Counts;
  sheet?: boolean;
  canDecide?: boolean;
  result: DocumentsFields200Data | undefined;
  /** The fields are asked for the first time, and have not come. */
  waiting?: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const tally = result ? countFields(result.fields) : null;
  return (
    <ReadAlert counts={counts} sheet={sheet}>
      {result || waiting ? (
        <>
          {tally ? (
            <AlertDescription>
              <span>
                {t("found.foundCount", { count: tally.found })}{" "}
                {tally.toCheck > 0
                  ? t("found.checkCount", { count: tally.toCheck })
                  : t("found.nothingToCheck")}
              </span>
            </AlertDescription>
          ) : (
            <WaitingLine width="w-56" />
          )}
          {result ? (
            <AlertDescription>
              {t("found.reader", {
                reader: result.reader.mock
                  ? t("found.readerMock")
                  : t("found.readerModel", { model: result.reader.model }),
              })}
            </AlertDescription>
          ) : (
            <WaitingLine width="w-52" />
          )}
          {result && result.warnings.length > 0 ? (
            <AlertDescription>
              <ul
                aria-label={t("found.warningsLabel")}
                className="flex flex-col gap-0.5"
              >
                {result.warnings.map((warning) => (
                  <li key={warning}>{t(`found.warnings.${warning}`)}</li>
                ))}
              </ul>
            </AlertDescription>
          ) : null}
          <AlertDescription>{t("found.confidenceNote")}</AlertDescription>
          {canDecide ? (
            <AlertDescription>{t("found.savedAsYouGo")}</AlertDescription>
          ) : null}
        </>
      ) : null}
      <AlertDescription>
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
      </AlertDescription>
    </ReadAlert>
  );
}
