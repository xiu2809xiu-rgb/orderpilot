import { useTranslation } from "react-i18next";
import { CopyButton } from "@/components/common/CopyButton";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import { TraceLine } from "./TraceLine";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";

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

  if (document.status === "READ" && document.counts) {
    const { pages, segments, hidden } = document.counts;
    return (
      <Alert variant="success">
        <AlertTitle>
          {t("readText.done", {
            pages: t("readText.pages", { count: pages }),
            pieces: t("readText.pieces", { count: segments }),
          })}
        </AlertTitle>
        {hidden > 0 ? (
          <AlertDescription>
            {t("readText.hidden", { count: hidden })}
          </AlertDescription>
        ) : null}
        <AlertDescription>
          {demo ? t("readText.demoNote") : t("readText.fieldsLater")}
        </AlertDescription>
        {demo ? (
          <AlertAction>
            <Button
              type="button"
              onClick={onDemo}
              className="pointer-coarse:h-11"
            >
              {t("readText.demoOpen")}
            </Button>
          </AlertAction>
        ) : null}
      </Alert>
    );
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
        <AlertDescription>{t(`readText.refused.${code}`)}</AlertDescription>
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
