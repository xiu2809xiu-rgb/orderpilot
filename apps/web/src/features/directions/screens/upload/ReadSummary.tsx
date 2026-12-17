import { useTranslation } from "react-i18next";
import { AlertDescription } from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { PageView } from "./pdf/PageView";
import { ReadAlert } from "./ReadAlert";
import { SheetSummary } from "./SheetSummary";
import { isSheetName } from "./uploadRules";

/**
 * A document that was read before its fields were: what the server found, and
 * the stored file drawn below it, a page at a time, or for a spreadsheet or
 * CSV its sheets by their counts, as a sheet has nothing to draw (ADR 0082).
 * `demo` is true for one of the two sample files, whose scripted review
 * follows, labelled as a demo, and whose button comes after the page.
 */
export function ReadSummary({
  document,
  demo,
  onDemo,
  startPage,
}: {
  document: DocumentsRead200Data;
  demo: boolean;
  onDemo: () => void;
  startPage?: number;
}) {
  const { t } = useTranslation("directions-intake");
  if (!document.counts) return null;
  const sheet = isSheetName(document.name);
  return (
    <div className="flex flex-col gap-4">
      <ReadAlert counts={document.counts} sheet={sheet}>
        <AlertDescription>
          {demo ? t("readText.demoNote") : t("readText.fieldsLater")}
        </AlertDescription>
      </ReadAlert>
      {sheet ? (
        <SheetSummary documentId={document.id} name={document.name} />
      ) : (
        <PageView
          documentId={document.id}
          name={document.name}
          initialPage={startPage}
        />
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
