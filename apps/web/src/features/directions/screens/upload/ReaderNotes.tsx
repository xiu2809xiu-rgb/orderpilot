import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/kit/Alert";
import type { DocumentsFields200Data } from "@/lib/api/generated/model";

/**
 * What a person has to know before they trust a reading: text that may not be
 * visible on the page, and what the reader itself noted. Nothing at all when
 * there is nothing to note.
 */
export function ReaderNotes({
  hidden,
  sheet,
  warnings = [],
}: {
  /** How many pieces of text, or cells, may not be visible. */
  hidden: number;
  sheet: boolean;
  warnings?: DocumentsFields200Data["warnings"];
}) {
  const { t } = useTranslation("directions-intake");
  if (hidden === 0 && warnings.length === 0) return null;
  return (
    <Alert variant="warning">
      <AlertTitle>{t("found.warningsLabel")}</AlertTitle>
      <AlertDescription>
        <ul
          aria-label={t("found.warningsLabel")}
          className="flex flex-col gap-0.5"
        >
          {hidden > 0 ? (
            <li>
              {t(sheet ? "readText.hiddenCells" : "readText.hidden", {
                count: hidden,
              })}
            </li>
          ) : null}
          {warnings.map((warning) => (
            <li key={warning}>{t(`found.warnings.${warning}`)}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
