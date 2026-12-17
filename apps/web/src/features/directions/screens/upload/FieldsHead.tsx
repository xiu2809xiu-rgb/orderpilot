import { useTranslation } from "react-i18next";
import { AlertDescription } from "@/components/kit/Alert";
import type {
  DocumentsFields200Data,
  DocumentsRead200Data,
} from "@/lib/api/generated/model";
import { ReadAlert } from "./ReadAlert";
import type { FoundField } from "./foundFields";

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
 * loading, or could not be, it says only what is known and still says that
 * nothing is confirmed.
 */
export function FieldsHead({
  counts,
  sheet = false,
  canDecide = true,
  result,
}: {
  counts: Counts;
  sheet?: boolean;
  canDecide?: boolean;
  result: DocumentsFields200Data | undefined;
}) {
  const { t } = useTranslation("directions-intake");
  const tally = result ? countFields(result.fields) : null;
  return (
    <ReadAlert counts={counts} sheet={sheet}>
      {result && tally ? (
        <>
          <AlertDescription>
            <span>
              {t("found.foundCount", { count: tally.found })}{" "}
              {tally.toCheck > 0
                ? t("found.checkCount", { count: tally.toCheck })
                : t("found.nothingToCheck")}
            </span>
          </AlertDescription>
          <AlertDescription>
            {t("found.reader", {
              reader: result.reader.mock
                ? t("found.readerMock")
                : t("found.readerModel", { model: result.reader.model }),
            })}
          </AlertDescription>
          {result.warnings.length > 0 ? (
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
        {t(
          result?.fields.some((field) => field.review.status !== "PENDING")
            ? "found.notConfirmedSome"
            : "found.notConfirmed",
        )}
      </AlertDescription>
    </ReadAlert>
  );
}
