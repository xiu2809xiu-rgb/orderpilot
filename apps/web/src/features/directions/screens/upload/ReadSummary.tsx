import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { PageView } from "./pdf/PageView";
import { SheetSummary } from "./SheetSummary";
import { kindOfName } from "./uploadRules";

/**
 * A document that was read: what the server found, and the stored file drawn
 * below it, a page at a time. `demo` is true for one of the two sample files,
 * whose scripted review follows, labelled as a demo, and whose button comes
 * after the page.
 */
export function ReadSummary({
  document,
  demo,
  onDemo,
}: {
  document: DocumentsRead200Data;
  demo: boolean;
  onDemo: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  if (!document.counts) return null;
  const { pages, segments, hidden } = document.counts;
  // A spreadsheet or CSV has sheets and cells, and nothing to draw (ADR 0082).
  const kind = kindOfName(document.name);
  const sheet = kind === "xlsx" || kind === "csv";
  return (
    <div className="flex flex-col gap-4">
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
        <AlertDescription>
          {demo ? t("readText.demoNote") : t("readText.fieldsLater")}
        </AlertDescription>
      </Alert>
      {sheet ? (
        <SheetSummary documentId={document.id} name={document.name} />
      ) : (
        <PageView documentId={document.id} name={document.name} />
      )}
      {demo ? (
        <div>
          <Button
            type="button"
            onClick={onDemo}
            className="pointer-coarse:h-11"
          >
            {t("readText.demoOpen")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
