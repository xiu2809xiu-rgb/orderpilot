import { useTranslation } from "react-i18next";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import { describeError } from "@/lib/errors";
import { documentRefusalOf } from "./documentRefusal";
import { TraceLine } from "./TraceLine";
import type { SendState } from "./useDocumentUpload";

/**
 * Why the file that was sent was not stored: refused, with the server's reason
 * in words, or not sent at all. Each carries the trace id, and a failure that is
 * worth a second try offers one. A file on its way, and a stored one, are the
 * card's to say.
 */
export function UploadOutcome({
  state,
  onRetry,
}: {
  state: SendState;
  onRetry: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const { t: tc } = useTranslation("common");
  if (state.phase === "refused") {
    const code = documentRefusalOf(state.error);
    const { message, traceId } = describeError(state.error, tc);
    return (
      <Alert variant="destructive">
        <AlertTitle>
          {code ? t(`send.refusals.${code}`, { size: state.limitMb }) : message}
        </AlertTitle>
        <TraceLine traceId={traceId} />
      </Alert>
    );
  }
  if (state.phase !== "failed") return null;
  const { message, traceId } = describeError(state.error, tc);
  return (
    <Alert variant="destructive">
      <AlertTitle>{t("send.failed")}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      <TraceLine traceId={traceId} />
      <AlertAction>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="pointer-coarse:h-11"
        >
          {t("send.retry")}
        </Button>
      </AlertAction>
    </Alert>
  );
}
