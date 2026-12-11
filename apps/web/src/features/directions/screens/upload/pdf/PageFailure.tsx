import { useTranslation } from "react-i18next";
import { CopyButton } from "@/components/common/CopyButton";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import { ApiError, traceIdOf } from "@/lib/api/errors";
import { describeError } from "@/lib/errors";
import { PdfFailure } from "./pdfFailure";

/**
 * Why the page is not drawn, when it is not: no permission (the file carries
 * prices), not found, or a failure of the download, the chunk or pdf.js. Each
 * says why in words: a failure inside the browser has its own reasons, since
 * pdf.js and the browser give none a person can use. A failure that is not the
 * API's has no trace id, and says so once. Try again is for what trying again
 * can mend: not a 403, and not a 404.
 */
export function PageFailure({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const { t: tc } = useTranslation("common");
  if (error instanceof ApiError && error.status === 403) {
    return (
      <Alert variant="warning">
        <AlertTitle>{t("pageView.denied.title")}</AlertTitle>
        <AlertDescription>{t("pageView.denied.description")}</AlertDescription>
      </Alert>
    );
  }
  const traceId = traceIdOf(error);
  if (error instanceof ApiError && error.status === 404) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("pageView.notFound.title")}</AlertTitle>
        <AlertDescription>
          {t("pageView.notFound.description")}
        </AlertDescription>
        <TraceId traceId={traceId} />
      </Alert>
    );
  }
  // A failure inside this browser has its own reason; the rest are the API's or the client's.
  const message =
    error instanceof PdfFailure
      ? t(`pageView.failed.reasons.${error.kind}`)
      : describeError(error, tc).message;
  return (
    <Alert variant="destructive">
      <AlertTitle>{t("pageView.failed.title")}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      {traceId ? (
        <TraceId traceId={traceId} />
      ) : (
        <AlertDescription>{t("pageView.failed.traceNote")}</AlertDescription>
      )}
      <AlertAction>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={(event) => {
            // This button goes as soon as the retry starts, and focus would fall
            // to the page's body: the view's section outlives both failures.
            const view = event.currentTarget.closest("section");
            onRetry();
            view?.focus();
          }}
          className="pointer-coarse:h-11"
        >
          {t("pageView.failed.retry")}
        </Button>
      </AlertAction>
    </Alert>
  );
}

function TraceId({ traceId }: { traceId: string | undefined }) {
  const { t: tc } = useTranslation("common");
  if (!traceId) return null;
  return (
    <AlertDescription>
      <span className="flex flex-wrap items-center gap-s2">
        <span>{tc("errors.traceId")}</span>
        <code data-numeric>{traceId}</code>
        <CopyButton value={traceId} what={tc("errors.traceId")} />
      </span>
    </AlertDescription>
  );
}
