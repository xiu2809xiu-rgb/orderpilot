import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Blocker } from "react-router";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRestoreFocus } from "@/lib/useRestoreFocus";

/** The forms' own question, for a change that stays on the same page. */
export function LeaveDialog({
  blocker,
  returnTo,
}: {
  blocker: Blocker;
  /** Where focus goes when the person stays. */
  returnTo: () => HTMLElement | null;
}) {
  const { t } = useTranslation("form");
  const stay = useRef<HTMLButtonElement>(null);
  const focus = useRestoreFocus(() => stay.current);
  return (
    <Dialog
      open={blocker.state === "blocked"}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.();
      }}
    >
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={focus.onOpenAutoFocus}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // A change of tab takes the field and the heading with it: the tab
          // the person went to is what is left to stand on.
          const target =
            returnTo() ??
            document.querySelector<HTMLElement>(
              '[role="tab"][aria-selected="true"]',
            );
          target?.focus();
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle>{t("unsaved.title")}</DialogTitle>
          <DialogDescription>{t("unsaved.lost")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              blocker.proceed?.();
            }}
          >
            {t("unsaved.leave")}
          </Button>
          <Button
            ref={stay}
            onClick={() => {
              blocker.reset?.();
            }}
          >
            {t("unsaved.stay")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
