import { Loader2 } from "lucide-react";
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
 * What became of the file that was sent: on its way, refused with the
 * server's reason in words, or not sent at all (stored is the reading's to say). Each failure carries the trace
 * id, and a failure that is worth a second try offers one.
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
  if (state.phase === "idle") return null;
  if (state.phase === "sending") {
    return (
      <p
        role="status"
        className="fs-14 flex items-center gap-2 text-muted-foreground"
      >
        <Loader2
          aria-hidden="true"
          className="size-4 motion-safe:animate-spin"
        />
        {t("send.sending", { name: state.name })}
      </p>
    );
  }
  // A stored file moves the page on to the reading, which says the rest.
  if (state.phase === "stored") return null;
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
