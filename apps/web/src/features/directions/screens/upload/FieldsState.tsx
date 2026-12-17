import { ApiError } from "@/lib/api/errors";
import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { CopyButton } from "@/components/common/CopyButton";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { describeError } from "@/lib/errors";

/** The place of the list while the fields are on their way. */
export function FieldsLoading() {
  const { t } = useTranslation("directions-intake");
  return (
    <Skeleton
      role="status"
      aria-label={t("found.loading")}
      className="h-64 w-full"
    />
  );
}

/** No field was found at all: the pages stay, and the person is told so. */
export function FieldsEmpty() {
  const { t } = useTranslation("directions-intake");
  return (
    <Alert>
      <AlertTitle>{t("found.empty.title")}</AlertTitle>
      <AlertDescription>{t("found.empty.description")}</AlertDescription>
    </Alert>
  );
}

/**
 * The fields could not be had: a role that may not see prices is told so
 * (403 is the server's answer, never a hidden button), anything else shows the
 * error with its trace id and offers Try again. The page beside it stays.
 */
export function FieldsFailed({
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
        <AlertTitle>{t("found.denied.title")}</AlertTitle>
        <AlertDescription>{t("found.denied.description")}</AlertDescription>
      </Alert>
    );
  }
  const { message, traceId } = describeError(error, tc);
  return (
    <Alert variant="destructive">
      <AlertTitle>{t("found.error.title")}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      {traceId ? (
        <AlertDescription>
          <span className="flex flex-wrap items-center gap-1">
            <span>{tc("errors.traceId")}</span>
            <code data-numeric>{traceId}</code>
            <CopyButton value={traceId} what={tc("errors.traceId")} showLabel />
          </span>
        </AlertDescription>
      ) : null}
      <AlertAction>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="pointer-coarse:h-11"
        >
          {t("found.error.retry")}
        </Button>
      </AlertAction>
    </Alert>
  );
}
