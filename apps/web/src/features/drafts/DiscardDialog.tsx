import { DRAFT_REASON_MAX_LENGTH } from "@orderpilot/shared";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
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

/** Asks once, with a reason if the person has one to give. */
export function DiscardDialog({
  subject,
  onDiscard,
  onClose,
  returnTo,
}: {
  subject: string;
  onDiscard: (reason: string) => Promise<void>;
  onClose: () => void;
  returnTo: () => HTMLElement | null;
}) {
  const { t } = useTranslation("drafts");
  const id = useId();
  const keep = useRef<HTMLButtonElement>(null);
  const going = useRef(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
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
        className="sm:max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          keep.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnTo()?.focus();
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle>{t("discard.title")}</DialogTitle>
          <DialogDescription>{t("discard.body")}</DialogDescription>
        </DialogHeader>
        <p className="fs-14 font-medium [overflow-wrap:anywhere]">{subject}</p>
        <div className="space-y-1">
          <Label htmlFor={`${id}-reason`}>{t("discard.reason")}</Label>
          <Textarea
            id={`${id}-reason`}
            rows={2}
            maxLength={DRAFT_REASON_MAX_LENGTH}
            value={reason}
            aria-describedby={`${id}-count`}
            onChange={(event) => {
              setReason(event.target.value);
            }}
          />
          <p id={`${id}-count`} className="fs-12 text-muted-foreground">
            {t("discard.reasonCount", {
              count: reason.length,
              max: DRAFT_REASON_MAX_LENGTH,
            })}
          </p>
        </div>
        {busy ? (
          <p role="status" className="fs-14 text-muted-foreground">
            {t("discard.busy")}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            ref={keep}
            type="button"
            variant="outline"
            className="max-sm:min-h-11"
            aria-disabled={busy}
            onClick={close}
          >
            {t("discard.keep")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="max-sm:min-h-11"
            aria-disabled={busy}
            aria-busy={busy}
            onClick={() => {
              if (going.current) return;
              going.current = true;
              setBusy(true);
              void onDiscard(reason.trim());
            }}
          >
            {t("discard.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
