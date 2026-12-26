import { useTranslation } from "react-i18next";
import { Alert, AlertAction, AlertTitle } from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import { TraceLine } from "@/features/directions/screens/upload/TraceLine";
import { describeError } from "@/lib/errors";

/**
 * The footer's line for a list of attached files that could not be read (#656).
 * Without it the footer would say "No attachments yet." about an order that may
 * hold some. It names what happened, gives the trace id and offers a retry.
 */
export function AttachListError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  const { t } = useTranslation("orders");
  const { t: tc } = useTranslation("common");
  return (
    <Alert variant="destructive">
      <AlertTitle>{t("attachments.listFailed")}</AlertTitle>
      <TraceLine traceId={describeError(error, tc).traceId} />
      <AlertAction>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="pointer-coarse:h-11"
          onClick={onRetry}
        >
          {t("attachments.listRetry")}
        </Button>
      </AlertAction>
    </Alert>
  );
}
