import type { Draft } from "@orderpilot/shared";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ProgressButton } from "@/components/common/ProgressButton";
import { ScrollRegion } from "@/components/common/ScrollRegion";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DraftAddress } from "./DraftAddress";
import { DraftText } from "./DraftText";
import { OldQuantities } from "./OldQuantities";

/**
 * Exactly what will leave, and the one press that sends it, with the task it
 * finishes and a word on quantities that are not today's. Focus starts on
 * Cancel, and a second press while it is on its way does nothing.
 */
export function SendDialog({
  draft,
  finishesTask,
  onSend,
  onClose,
  returnTo,
}: {
  draft: Draft;
  /** Whether sending it also finishes the person's own open task. */
  finishesTask: boolean;
  onSend: () => Promise<void>;
  onClose: () => void;
  /** Where focus goes when the dialog has gone. */
  returnTo: () => HTMLElement | null;
}) {
  const { t } = useTranslation("drafts");
  const cancel = useRef<HTMLButtonElement>(null);
  const going = useRef(false);
  const [busy, setBusy] = useState(false);
  const close = () => {
    if (!going.current) onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancel.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnTo()?.focus();
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle>{t("send.title")}</DialogTitle>
          <DialogDescription asChild>
            <div className="space-y-s2">
              <p>{t(finishesTask ? "send.lineWithTask" : "send.line")}</p>
              {draft.quantitiesNow ? (
                <OldQuantities lines={draft.quantitiesNow} />
              ) : null}
            </div>
          </DialogDescription>
        </DialogHeader>
        <DraftAddress draft={draft} />
        <ScrollRegion
          label={t("send.region")}
          className="max-h-[36dvh] rounded-md border p-s2"
        >
          <DraftText text={draft.body} />
        </ScrollRegion>
        <DialogFooter>
          <Button
            ref={cancel}
            type="button"
            variant="outline"
            className="max-sm:min-h-11"
            aria-disabled={busy}
            onClick={close}
          >
            {t("send.cancel")}
          </Button>
          <ProgressButton
            type="button"
            className="max-sm:min-h-11"
            progress={busy ? "working" : "idle"}
            onClick={() => {
              if (going.current) return;
              going.current = true;
              setBusy(true);
              void onSend();
            }}
          >
            {t("send.confirm")}
          </ProgressButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
