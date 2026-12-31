import { useTranslation } from "react-i18next";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { OpenDemoReview } from "./OpenDemoReview";
import { PageView } from "./pdf/PageView";
import { ReadLines } from "./ReadLines";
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
      <ReadLines counts={document.counts} sheet={sheet}>
        <p>{demo ? t("readText.demoNote") : t("readText.fieldsLater")}</p>
      </ReadLines>
      {sheet ? (
        <SheetSummary
          documentId={document.id}
          name={document.name}
          sheets={document.counts.pages}
        />
      ) : (
        <PageView
          documentId={document.id}
          name={document.name}
          total={document.counts.pages}
          initialPage={startPage}
        />
      )}
      {demo ? <OpenDemoReview onDemo={onDemo} /> : null}
    </div>
  );
}
