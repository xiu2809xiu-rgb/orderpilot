import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/kit/Alert";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { FieldsFound } from "./FieldsFound";
import { PageView } from "./pdf/PageView";
import { ReadingFailed } from "./ReadingFailed";
import { ReadingNotRead } from "./ReadingNotRead";
import { ReadingRefused } from "./ReadingRefused";
import { ReadSummary } from "./ReadSummary";
import { effectiveType } from "./reviewTypes";
import { SheetSummary } from "./SheetSummary";
import { TypeFound } from "./TypeFound";
import { isSheetName } from "./uploadRules";

/** The reasons a document is stored and its fields are not read, as opposed to a scan or an unattested file. */
const FIELDS_NOT_READ = [
  "too_long",
  "too_many_lines",
  "scan_too_long",
  "nothing_legible",
];

/**
 * What became of the reading, once nothing is moving any more: the fields
 * found (and, once a person has confirmed them, the confirmed document), or the plain reason there are none. A failed document offers Try again
 * while it has tries left. Where the pages are stored (the counts are there)
 * and the file may be served, the page is drawn under the message, so a person
 * whose fields could not be read still sees their file; a spreadsheet or CSV
 * shows its sheets by their counts instead, as it has nothing to draw. `demo` is true for one
 * of the two sample files, whose scripted review follows, labelled as a demo.
 */
export function ReadingOutcome({
  document,
  demo,
  retrying,
  retryFailed,
  onRetry,
  onDemo,
  startPage,
}: {
  document: DocumentsRead200Data;
  demo: boolean;
  retrying: boolean;
  retryFailed: boolean;
  onRetry: () => void;
  onDemo: () => void;
  startPage?: number;
}) {
  const { t } = useTranslation("directions-intake");
  const code = document.reasonCode;
  const { status } = document;

  // A confirmed document is the same page, read only: FieldsFound draws it by the fields' own status.
  if (
    (status === "NEEDS_REVIEW" || status === "CONFIRMED") &&
    document.counts
  ) {
    // Fields are shown only while the type that stands is the type they were read as: any other state has none to show (ADR 0096).
    const { classification } = document;
    if (
      classification &&
      effectiveType(classification) !== document.fieldsReadAs
    ) {
      return (
        <TypeFound
          document={document}
          classification={classification}
          startPage={startPage}
        />
      );
    }
    return (
      <FieldsFound
        document={document}
        demo={demo}
        onDemo={onDemo}
        startPage={startPage}
      />
    );
  }
  if (status === "READ" && document.counts) {
    return (
      <ReadSummary
        document={document}
        demo={demo}
        onDemo={onDemo}
        startPage={startPage}
      />
    );
  }
  if (status === "REFUSED" && code) {
    return <ReadingRefused document={document} code={code} />;
  }
  if (status === "BLOCKED_BY_POLICY" && code) {
    // A blocked document is not served: the data rule held it back whole.
    return <ReadingNotRead document={document} code={code} />;
  }
  const message =
    status === "UNSUPPORTED" && code ? (
      FIELDS_NOT_READ.includes(code) ? (
        <ReadingNotRead document={document} code={code} />
      ) : (
        <Alert>
          <AlertTitle>{t("readText.unsupported.title")}</AlertTitle>
          <AlertDescription>
            {t(`readText.unsupported.${code}`)}
          </AlertDescription>
        </Alert>
      )
    ) : status === "FAILED" && code ? (
      <ReadingFailed
        document={document}
        code={code}
        retrying={retrying}
        retryFailed={retryFailed}
        onRetry={onRetry}
      />
    ) : null;
  if (!message) return null;
  return document.counts ? (
    <div className="flex flex-col gap-4">
      {message}
      {isSheetName(document.name) ? (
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
        />
      )}
    </div>
  ) : (
    message
  );
}
