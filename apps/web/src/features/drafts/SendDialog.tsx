import type { Draft } from "@orderpilot/shared";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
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

/**
 * Exactly what will leave, and the one press that sends it. Focus starts on
 * Cancel, and a second press while it is on its way does nothing.
 */
export function SendDialog({
  draft,
  onSend,
  onClose,
  returnTo,
}: {
  draft: Draft;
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
          <DialogDescription>{t("send.line")}</DialogDescription>
        </DialogHeader>
        <DraftAddress draft={draft} />
        <ScrollRegion
          label={t("send.region")}
          className="max-h-[36dvh] rounded-md border p-s2"
        >
          <DraftText text={draft.body} />
        </ScrollRegion>
        {busy ? (
          <p role="status" className="fs-14 text-muted-foreground">
            {t("send.busy")}
          </p>
        ) : null}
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
          <Button
            type="button"
            className="max-sm:min-h-11"
            aria-disabled={busy}
            aria-busy={busy}
            onClick={() => {
              if (going.current) return;
              going.current = true;
              setBusy(true);
              void onSend();
            }}
          >
            {t("send.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
