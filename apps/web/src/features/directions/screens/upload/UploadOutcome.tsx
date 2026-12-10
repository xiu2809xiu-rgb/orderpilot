import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CopyButton } from "@/components/common/CopyButton";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import { describeError } from "@/lib/errors";
import { documentRefusalOf } from "./documentRefusal";
import { sizeText } from "./sizeText";
import type { SendState } from "./useDocumentUpload";

/** The trace id of a failure, with a button to copy it, so a person can quote it. */
function TraceLine({ traceId }: { traceId: string | undefined }) {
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

/**
 * What became of the file that was sent: on its way, stored, refused with the
 * server's reason in words, or not sent at all. Each failure carries the trace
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
  if (state.phase === "stored") {
    const { document } = state;
    return (
      <Alert variant="success">
        <AlertTitle>
          {document.duplicate ? t("send.already") : t("send.stored")}
        </AlertTitle>
        <AlertDescription>
          <span className="numeral">
            {t("send.facts", {
              name: document.name,
              size: sizeText(t, document.byteSize),
              fingerprint: document.fingerprint,
            })}
          </span>
        </AlertDescription>
        <AlertDescription>{t("send.next")}</AlertDescription>
      </Alert>
    );
  }
  if (state.phase === "refused") {
    const code = documentRefusalOf(state.error);
    const { message, traceId } = describeError(state.error, tc);
    return (
      <Alert variant="destructive">
        <AlertTitle>
          {code ? t(`send.refusals.${code}`, { size: 10 }) : message}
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
