import {
  actionReasonSchema,
  ACTION_REASON_MAX_LENGTH,
} from "@orderpilot/shared";
import { useEffect, useRef } from "react";
import { useFormState, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { matchesShortcut, shortcut } from "@/app/shell/shortcutRegistry";
import { HoldButton } from "@/components/common/HoldButton";
import { ProgressButton } from "@/components/common/ProgressButton";
import { toast } from "@/components/common/toast";
import {
  FormShell,
  TextAreaField,
  useFormSave,
  useZodForm,
} from "@/components/form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ReasonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel: string;
  /** For a step that is hard to undo: its button is held, or pressed twice. */
  hold?: boolean;
  /** The toast that ends the action. */
  doneMessage: string;
  /** Sends the reason. A throw lands on the field as the server's own words. */
  onConfirm: (reason: string) => Promise<unknown>;
}

/**
 * Void and Disable ask why, because the record is never deleted and the next
 * person must see the reason. The reason is required, its error sits under the
 * field, and Ctrl+Enter confirms from the keyboard. It ends with a toast. A Void
 * has no way back, so there Ctrl+Enter is only the first of two presses.
 */
export function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  hold = false,
  doneMessage,
  onConfirm,
}: ReasonDialogProps) {
  const { t } = useTranslation("list-page");
  const form = useZodForm({
    schema: actionReasonSchema,
    defaultValues: { reason: "" },
  });
  const { reset } = form;
  useEffect(() => {
    if (open) reset({ reason: "" });
  }, [open, reset]);

  const confirm = useFormSave(form, {
    onSave: async ({ reason }) => onConfirm(reason),
    onSaved: () => {
      toast.done(doneMessage);
      onOpenChange(false);
    },
  });
  const { isSubmitting } = useFormState({ control: form.control });
  const reason = useWatch({ control: form.control, name: "reason" });
  const heldButton = useRef<HTMLButtonElement>(null);
  const shared = {
    // No tick: the dialog goes with its work, and the message has one.
    progress: isSubmitting ? ("working" as const) : ("idle" as const),
    className: "pointer-coarse:h-11",
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // A phone turned on its side is 390 px tall: the dialog scrolls inside itself.
        className="max-h-[calc(100dvh-1rem)] sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">
              {t("reason.description")}
            </DialogDescription>
          )}
        </DialogHeader>
        <FormShell
          form={form}
          leaveGuard={false}
          onKeyDown={(event) => {
            if (!matchesShortcut(shortcut("confirm"), event)) return;
            // The held button took them itself, or left them because the key stays down.
            if (event.defaultPrevented) return;
            event.preventDefault();
            if (!hold) {
              void confirm();
              return;
            }
            heldButton.current?.focus();
            heldButton.current?.click();
          }}
        >
          <TextAreaField
            control={form.control}
            name="reason"
            label={t("reason.label")}
            hint={t(hold ? "reason.holdHint" : "reason.hint")}
            required
            rows={3}
            maxLength={ACTION_REASON_MAX_LENGTH}
          />
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              className="pointer-coarse:h-11"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t("reason.cancel")}
            </Button>
            {hold ? (
              <HoldButton
                {...shared}
                ref={heldButton}
                ready={actionReasonSchema.safeParse({ reason }).success}
                onConfirm={() => void confirm()}
              >
                {confirmLabel}
              </HoldButton>
            ) : (
              <ProgressButton
                {...shared}
                type="button"
                onClick={() => void confirm()}
              >
                {confirmLabel}
              </ProgressButton>
            )}
          </DialogFooter>
        </FormShell>
      </DialogContent>
    </Dialog>
  );
}
