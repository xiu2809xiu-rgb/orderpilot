import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ProgressButton } from "@/components/common/ProgressButton";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { UsersList200DataItem } from "@/lib/api/generated/model";

const PRESSABLE = "pointer-coarse:h-11 aria-disabled:pointer-events-none";

/**
 * The step before a two-step reset (#388), because nothing can take it back:
 * the person signs in with a password alone until they turn it on again, and
 * every session of theirs ends. Focus starts on Cancel, so Enter never resets
 * by habit. While the reset is in flight its button shows a ring, both are
 * `aria-disabled`, and Escape and an outside click do nothing, nor does a
 * second press.
 */
export function ResetTwoStepDialog({
  user,
  busy,
  onConfirm,
}: {
  user: UsersList200DataItem;
  busy: boolean;
  /** Sends the reset; calls `close` once the server has answered. */
  onConfirm: (user: UsersList200DataItem, close: () => void) => void;
}) {
  const { t } = useTranslation("governance");
  const [open, setOpen] = useState(false);
  const pressed = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const name = user.displayName;
  const hold = (event: Event) => {
    if (busy) event.preventDefault();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        pressed.current = false;
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="xs"
          className="pointer-coarse:h-11"
          aria-label={t("users.reset.actionFor", { name })}
        >
          {t("users.reset.action")}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] sm:max-w-md"
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancel.current?.focus();
        }}
        onEscapeKeyDown={hold}
        onInteractOutside={hold}
      >
        <DialogHeader className="text-left">
          <DialogTitle>{t("users.reset.title", { name })}</DialogTitle>
          <DialogDescription>
            {t("users.reset.consequence", { name })}
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          {t("users.reset.notUndone")}
        </p>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            ref={cancel}
            type="button"
            variant="outline"
            aria-disabled={busy || undefined}
            className={PRESSABLE}
            onClick={() => {
              if (!busy) setOpen(false);
            }}
          >
            {t("users.reset.cancel")}
          </Button>
          <ProgressButton
            type="button"
            variant="destructive"
            progress={busy ? "working" : "idle"}
            className={PRESSABLE}
            onClick={() => {
              // The button keeps the focus, so this keeps a second press out until it shows that it works.
              if (pressed.current) return;
              pressed.current = true;
              onConfirm(user, () => {
                setOpen(false);
              });
            }}
          >
            {t("users.reset.confirm")}
          </ProgressButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
