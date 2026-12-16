import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/kit/Alert";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";

/**
 * What the reading of the text found: the pages and pieces of text, and how
 * many may not be visible, or for a spreadsheet or CSV its sheets and cells
 * (ADR 0082). What else there is to say about the document comes after it as
 * `children`.
 */
export function ReadAlert({
  counts,
  sheet = false,
  children,
}: {
  counts: NonNullable<DocumentsRead200Data["counts"]>;
  sheet?: boolean;
  children?: ReactNode;
}) {
  const { t } = useTranslation("directions-intake");
  const { pages, segments, hidden } = counts;
  return (
    <Alert variant="success">
      <AlertTitle>
        {sheet
          ? t("readText.doneSheets", {
              sheets: t("readText.sheets", { count: pages }),
              cells: t("readText.cells", { count: segments }),
            })
          : t("readText.done", {
              pages: t("readText.pages", { count: pages }),
              pieces: t("readText.pieces", { count: segments }),
            })}
      </AlertTitle>
      {hidden > 0 ? (
        <AlertDescription>
          {t(sheet ? "readText.hiddenCells" : "readText.hidden", {
            count: hidden,
          })}
        </AlertDescription>
      ) : null}
      {children}
    </Alert>
  );
}
