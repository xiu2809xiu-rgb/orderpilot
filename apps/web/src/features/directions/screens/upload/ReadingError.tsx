import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { CopyButton } from "@/components/common/CopyButton";
import { ProgressButton } from "@/components/common/ProgressButton";
import { Button } from "@/components/ui/button";
import { describeError } from "@/lib/errors";
import { isGone } from "./useDocumentReading";

/**
 * Says that asking how reading is going failed, with the trace id to quote.
 * Check again asks once more. An address that holds a document that cannot be
 * reached (deleted, another visitor's, or unknown: one 404) is not a failure
 * to try again: it is said plainly as a notice, and Add another file is the
 * only way on, since checking again can never work (ADR 0090).
 */
export function ReadingError({
  error,
  checking,
  onCheck,
  onAgain,
}: {
  error: unknown;
  /** Check again was pressed, and the answer is on its way. */
  checking: boolean;
  onCheck: () => void;
  onAgain: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const { t: tc } = useTranslation("common");
  const { message, traceId } = describeError(error, tc);
  const gone = isGone(error);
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
          <ProgressButton
            type="button"
            variant="outline"
            size="sm"
            progress={checking ? "working" : "idle"}
            onClick={onCheck}
            className="pointer-coarse:h-11"
          >
            {t("readText.checkingRetry")}
          </ProgressButton>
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
