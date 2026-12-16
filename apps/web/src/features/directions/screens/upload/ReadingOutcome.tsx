import { useTranslation } from "react-i18next";
import { CopyButton } from "@/components/common/CopyButton";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import { ReadSummary } from "./ReadSummary";
import { TraceLine } from "./TraceLine";
import { kindOfName } from "./uploadRules";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";

/** The refusals whose words differ for a spreadsheet or CSV: a sheet has cells, not pages. */
const SHEET_REFUSALS: ReadonlySet<string> = new Set([
  "too_many_pages",
  "too_much_text",
  "too_large_unpacked",
  "unreadable",
]);

/**
 * What became of the reading, once it has finished: the counts, or the plain
 * reason it did not give any. A failed document offers Try again while it has
 * tries left. `demo` is true for one of the two sample files, whose scripted
 * review follows, labelled as a demo.
 */
export function ReadingOutcome({
  document,
  demo,
  retrying,
  retryFailed,
  onRetry,
  onDemo,
}: {
  document: DocumentsRead200Data;
  demo: boolean;
  retrying: boolean;
  retryFailed: boolean;
  onRetry: () => void;
  onDemo: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const code = document.reasonCode;
  // A sheet is refused for its own reasons, worded for sheets and cells and not for pages (ADR 0082).
  const kind = kindOfName(document.name);
  const sheet = kind === "xlsx" || kind === "csv";
  const refusedKey = (reason: string) =>
    sheet && SHEET_REFUSALS.has(reason)
      ? `readText.refusedSheet.${reason}`
      : `readText.refused.${reason}`;

  if (document.status === "READ" && document.counts) {
    return <ReadSummary document={document} demo={demo} onDemo={onDemo} />;
  }
  if (document.status === "UNSUPPORTED" && code) {
    return (
      <Alert>
        <AlertTitle>{t("readText.unsupported.title")}</AlertTitle>
        <AlertDescription>{t(`readText.unsupported.${code}`)}</AlertDescription>
      </Alert>
    );
  }
  if (document.status === "REFUSED" && code) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("readText.refused.title")}</AlertTitle>
        <AlertDescription>{t(refusedKey(code))}</AlertDescription>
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
  if (document.status === "FAILED" && code) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("readText.failed.title")}</AlertTitle>
        <AlertDescription>{t(`readText.failed.${code}`)}</AlertDescription>
        <AlertDescription>
          {t("readText.failed.code")} <code data-numeric>{code}</code>
        </AlertDescription>
        <TraceLine traceId={document.traceId} />
        {retryFailed ? (
          <AlertDescription>
            {t("readText.failed.retryFailed")}
          </AlertDescription>
        ) : null}
        {document.canRetry ? (
          <AlertAction>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={retrying}
              onClick={onRetry}
              className="pointer-coarse:h-11"
            >
              {retrying
                ? t("readText.failed.retrying")
                : t("readText.failed.retry")}
            </Button>
          </AlertAction>
        ) : (
          <AlertDescription>{t("readText.failed.noMore")}</AlertDescription>
        )}
      </Alert>
    );
  }
  return null;
}
