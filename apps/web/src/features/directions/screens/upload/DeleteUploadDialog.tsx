import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ProgressButton } from "@/components/common/ProgressButton";
import { Alert, AlertDescription } from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError } from "@/lib/api/errors";
import { describeError } from "@/lib/errors";
import { useRestoreFocus } from "@/lib/useRestoreFocus";

/**
 * The one question before an upload is deleted. Cancel takes focus, so Enter
 * never deletes, and Escape cancels. It says what goes at once and what does
 * not, in the words of ADR 0090. A failure stays in the dialog with its trace
 * id, and the button to try again is the same one.
 */
export function DeleteUploadDialog({
  open,
  working,
  pending,
  again,
  error,
  onCancel,
  onDelete,
}: {
  open: boolean;
  /** A job may still be running for it. */
  working: boolean;
  pending: boolean;
  /** A try has failed since the dialog opened. */
  again: boolean;
  error: unknown;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const { t: tc } = useTranslation("common");
  const cancel = useRef<HTMLButtonElement>(null);
  const focus = useRestoreFocus(() => cancel.current);
  const confirmedMeanwhile =
    error instanceof ApiError &&
    error.details.some((detail) => detail.message === "document_confirmed");
  const { message, traceId } = describeError(error, tc);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) onCancel();
      }}
    >
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={focus.onOpenAutoFocus}
        onCloseAutoFocus={focus.onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>{t("delete.title")}</DialogTitle>
          <DialogDescription>{t("delete.body")}</DialogDescription>
        </DialogHeader>
        {working ? (
          <p className="fs-14 text-muted-foreground">{t("delete.working")}</p>
        ) : null}
        {error !== null ? (
          <Alert variant="destructive">
            <AlertDescription>
              {confirmedMeanwhile ? t("delete.confirmedFirst") : message}
            </AlertDescription>
            {traceId ? (
              <AlertDescription>
                {tc("errors.traceId")} <code data-numeric>{traceId}</code>
              </AlertDescription>
            ) : null}
          </Alert>
        ) : null}
        <DialogFooter>
          <Button
            ref={cancel}
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onCancel}
          >
            {t("delete.cancel")}
          </Button>
          <ProgressButton
            type="button"
            variant="destructive"
            progress={pending ? "working" : "idle"}
            onClick={onDelete}
          >
            {again ? t("delete.retry") : t("delete.confirm")}
          </ProgressButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
