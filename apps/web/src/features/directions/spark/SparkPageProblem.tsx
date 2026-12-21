import { useTranslation } from "react-i18next";
import { CopyButton } from "@/components/common/CopyButton";
import { Alert, AlertDescription, AlertTitle } from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import { ApiError, traceIdOf } from "@/lib/api/errors";
import { PageFailure } from "../screens/upload/pdf/PageFailure";

/**
 * Why the page is not drawn: a 409 means the upload has not been read yet, and
 * says so with a trace id a person can quote; anything else is the shared
 * page failure.
 */
export function SparkPageProblem({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const { t } = useTranslation("directions-spark");
  const { t: tc } = useTranslation("common");
  if (error instanceof ApiError && error.status === 409) {
    const traceId = traceIdOf(error);
    return (
      <Alert variant="warning">
        <AlertTitle>{t("page.notRead.title")}</AlertTitle>
        <AlertDescription>{t("page.notRead.description")}</AlertDescription>
        {traceId ? (
          <AlertDescription>
            <span className="flex flex-wrap items-center gap-2">
              <span>{tc("errors.traceId")}</span>
              <code data-numeric>{traceId}</code>
              <CopyButton value={traceId} what={tc("errors.traceId")} />
            </span>
          </AlertDescription>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit pointer-coarse:min-h-11"
          onClick={retry}
        >
          {t("page.notRead.retry")}
        </Button>
      </Alert>
    );
  }
  return <PageFailure error={error} onRetry={retry} />;
}
