import { orderCancelInputSchema } from "@orderpilot/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorPanel, HoldButton, toast } from "@/components/common";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { workflowsCancelShortOrder } from "@/lib/api/generated/endpoints/workflows/workflows";

/**
 * Asks Support why before cancelling an order held for short stock (#251,
 * point 5). A cancel cannot be undone here, so focus starts on "Keep the
 * order", the reason is required, the button is held (ADR 0124), and the toast
 * offers no Undo.
 */
export function CancelOrderDialog({
  orderNo,
  onOpenChange,
  onCancelled,
}: {
  orderNo: string;
  onOpenChange: (open: boolean) => void;
  /** The order is cancelled: the page moves focus to what says so. */
  onCancelled: () => void;
}) {
  const { t } = useTranslation("workflows");
  const id = useId();
  const keep = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: (why: string) =>
      workflowsCancelShortOrder(orderNo, { reason: why }),
    onSuccess: async () => {
      onCancelled();
      onOpenChange(false);
      toast.done(t("cancel.toast.done", { orderNo }));
      await queryClient.invalidateQueries();
    },
    onError: () => toast.failed(t("cancel.toast.failed")),
  });

  function confirm() {
    const parsed = orderCancelInputSchema.safeParse({ reason });
    setMissing(!parsed.success);
    if (!parsed.success) {
      field.current?.focus();
      return;
    }
    cancel.mutate(parsed.data.reason);
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-md"
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          keep.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("cancel.title", { orderNo })}</DialogTitle>
          <DialogDescription>{t("cancel.body")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor={`${id}-reason`}>{t("cancel.reason")}</Label>
          <Textarea
            ref={field}
            id={`${id}-reason`}
            rows={3}
            maxLength={500}
            value={reason}
            aria-describedby={`${id}-hint`}
            aria-invalid={missing}
            onChange={(event) => {
              setReason(event.target.value);
              if (missing) setMissing(false);
            }}
          />
          <p id={`${id}-hint`} className="text-sm text-muted-foreground">
            {t("cancel.reasonHint")}
          </p>
          {missing ? (
            <p role="alert" className="text-sm text-destructive">
              {t("cancel.reasonRequired")}
            </p>
          ) : null}
        </div>
        {cancel.isError ? <ErrorPanel error={cancel.error} /> : null}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            ref={keep}
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={cancel.isPending}
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t("cancel.keep")}
          </Button>
          <HoldButton
            className="min-h-11"
            progress={cancel.isPending ? "working" : "idle"}
            ready={orderCancelInputSchema.safeParse({ reason }).success}
            onConfirm={confirm}
          >
            {t("cancel.confirm")}
          </HoldButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
