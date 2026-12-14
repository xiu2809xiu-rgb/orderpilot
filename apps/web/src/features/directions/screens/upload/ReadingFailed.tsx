import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import { TraceLine } from "./TraceLine";

/**
 * A reading that failed: what stopped it in words, its code and trace id to
 * quote, and Try again while it has tries left. The code is one of the read
 * codes (the reader of the text) or one of the AI codes (the reader of the
 * fields): the words file holds each.
 */
export function ReadingFailed({
  document,
  code,
  retrying,
  retryFailed,
  onRetry,
}: {
  document: DocumentsRead200Data;
  code: string;
  retrying: boolean;
  retryFailed: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  return (
    <Alert variant="destructive">
      <AlertTitle>{t("readText.failed.title")}</AlertTitle>
      <AlertDescription>{t(`readText.failed.${code}`)}</AlertDescription>
      <AlertDescription>
        {t("readText.failed.code")} <code data-numeric>{code}</code>
      </AlertDescription>
      <TraceLine traceId={document.traceId} />
      {retryFailed ? (
        <AlertDescription>{t("readText.failed.retryFailed")}</AlertDescription>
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
