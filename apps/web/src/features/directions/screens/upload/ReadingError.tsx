import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { CopyButton } from "@/components/common/CopyButton";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { describeError } from "@/lib/errors";

/**
 * Says that asking how reading is going failed, with the trace id to quote.
 * Check again asks once more. An address that holds a document that cannot be
 * reached (deleted, another visitor's, or unknown: one 404) is not a failure
 * to try again: it is said plainly as a notice, and Add another file is the
 * only way on, since checking again can never work (ADR 0090).
 */
export function ReadingError({
  error,
  onCheck,
  onAgain,
}: {
  error: unknown;
  onCheck: () => void;
  onAgain: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const { t: tc } = useTranslation("common");
  const { message, traceId } = describeError(error, tc);
  const gone = error instanceof ApiError && error.status === 404;
  return (
    <Alert variant={gone ? "default" : "destructive"}>
      <AlertTitle>
        {gone ? t("readText.gone") : t("readText.checkingFailed")}
      </AlertTitle>
      {gone ? null : <AlertDescription>{message}</AlertDescription>}
      {traceId ? (
        <AlertDescription>
          <span className="flex flex-wrap items-center gap-1">
            <span>{tc("errors.traceId")}</span>
            <code data-numeric>{traceId}</code>
            <CopyButton value={traceId} what={tc("errors.traceId")} showLabel />
          </span>
        </AlertDescription>
      ) : null}
      <AlertAction className="flex-wrap">
        {gone ? null : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onCheck}
            className="pointer-coarse:h-11"
          >
            {t("readText.checkingRetry")}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onAgain}
          className="pointer-coarse:h-11"
        >
          {t("readText.again")}
        </Button>
      </AlertAction>
    </Alert>
  );
}
