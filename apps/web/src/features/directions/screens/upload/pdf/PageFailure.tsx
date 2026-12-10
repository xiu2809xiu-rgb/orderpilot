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

/**
 * Why the page is not drawn, when it is not: no permission (the file carries
 * prices), not found, or a failure of the download, the chunk or pdf.js. Each
 * says why in words. A failure that is not the API's has no trace id, and says
 * so once. Try again is for what trying again can mend: not a 403, and not a 404.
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
  const { message } = describeError(error, tc);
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
          onClick={onRetry}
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
