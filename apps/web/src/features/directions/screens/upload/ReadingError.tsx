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
 * Check again asks once more. Add another file is the way out of an address
 * that holds a document that cannot be reached (another visitor's, or gone),
 * where checking again can never work.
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
  return (
    <Alert variant="destructive">
      <AlertTitle>{t("readText.checkingFailed")}</AlertTitle>
      <AlertDescription>
        {error instanceof ApiError && error.status === 404
          ? t("readText.gone")
          : message}
      </AlertDescription>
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
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onCheck}
          className="pointer-coarse:h-11"
        >
          {t("readText.checkingRetry")}
        </Button>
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
