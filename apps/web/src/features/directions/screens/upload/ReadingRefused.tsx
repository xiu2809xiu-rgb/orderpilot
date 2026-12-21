import { useTranslation } from "react-i18next";
import { CopyButton } from "@/components/common/CopyButton";
import { Alert, AlertDescription, AlertTitle } from "@/components/kit/Alert";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { TraceLine } from "./TraceLine";
import { isSheetName } from "./uploadRules";

/** The refusals whose words differ for a spreadsheet or CSV: a sheet has cells, not pages. */
const SHEET_REFUSALS: ReadonlySet<string> = new Set([
  "too_many_pages",
  "too_much_text",
  "too_large_unpacked",
  "unreadable",
]);

/** A file the server refused to read: why, its code and trace id, and whether its stored copy is gone. */
export function ReadingRefused({
  document,
  code,
}: {
  document: DocumentsRead200Data;
  code: string;
}) {
  const { t } = useTranslation("directions-intake");
  // A sheet is refused for its own reasons, worded for sheets and cells and not for pages (ADR 0082).
  const words =
    isSheetName(document.name) && SHEET_REFUSALS.has(code)
      ? `readText.refusedSheet.${code}`
      : `readText.refused.${code}`;
  return (
    <Alert variant="destructive">
      <AlertTitle>{t("readText.refused.title")}</AlertTitle>
      <AlertDescription>{t(words)}</AlertDescription>
      <AlertDescription>
        <span className="flex flex-wrap items-center gap-s2">
          <span>{t("readText.refused.code")}</span>
          <code data-numeric>{code}</code>
          <CopyButton value={code} what={t("readText.refused.code")} />
        </span>
      </AlertDescription>
      <AlertDescription>
        {document.objectDeleted
          ? t("readText.refused.stored")
          : t("readText.refused.storedPending")}
      </AlertDescription>
      <TraceLine traceId={document.traceId} />
    </Alert>
  );
}
