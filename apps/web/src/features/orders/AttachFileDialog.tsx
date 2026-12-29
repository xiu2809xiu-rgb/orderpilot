import { useCallback, useState } from "react";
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
} from "@/components/ui/dialog";
import type { Origin } from "@/features/directions/screens/upload/OriginQuestion";
import {
  precheck,
  type Refusal,
} from "@/features/directions/screens/upload/uploadRules";
import { AttachFileBody } from "./AttachFileBody";
import { useAttachFile } from "./useAttachFile";

interface AttachFileDialogProps {
  orderNo: string;
  onClose: () => void;
}

/**
 * Attach a file to a saved order (#656): choose one file, say whether it is
 * synthetic demo data, and press Attach. The file goes through the upload route
 * with every rule it has, then it is linked to the order. While either request
 * is on its way the dialog stays open and takes no second press. The one
 * primary button of the dialog is Attach; the button that opened it, in the
 * form's footer, is a plain one.
 */
export function AttachFileDialog({ orderNo, onClose }: AttachFileDialogProps) {
  const { t } = useTranslation("orders");
  const [file, setFile] = useState<File | null>(null);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [refusal, setRefusal] = useState<{
    reason: Refusal;
    name: string;
  } | null>(null);
  const run = useAttachFile(orderNo, onClose);
  const { forget } = run;
  const busy =
    run.upload.phase === "sending" || run.attach.phase === "attaching";
  const ready = file !== null && origin !== null && !busy;

  const choose = useCallback(
    (next: File | null) => {
      forget();
      setRefusal(null);
      setFile(next);
    },
    [forget],
  );
  const press = () => {
    if (ready) void run.run(file, origin === "synthetic");
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-lg"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle>
            {t("attachments.dialog.title", { orderNo })}
          </DialogTitle>
          <DialogDescription>
            {t("attachments.dialog.description")}
          </DialogDescription>
        </DialogHeader>
        <AttachFileBody
          file={file}
          origin={origin}
          refusal={refusal}
          upload={run.upload}
          attach={run.attach}
          busy={busy}
          onFile={choose}
          onFiles={(files) => {
            const [first] = files;
            if (!first) return;
            const early = precheck(first.name, first.size);
            setRefusal(early ? { reason: early, name: first.name } : null);
            if (early === null) choose(first);
          }}
          onOrigin={setOrigin}
          onRetry={press}
        />
        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            className="pointer-coarse:h-11"
            aria-disabled={busy || undefined}
            onClick={() => {
              if (!busy) onClose();
            }}
          >
            {t("attachments.dialog.cancel")}
          </Button>
          <ProgressButton
            type="button"
            className="pointer-coarse:h-11 aria-disabled:cursor-not-allowed"
            progress={busy ? "working" : "idle"}
            aria-disabled={!ready || undefined}
            onClick={press}
          >
            {t("attachments.dialog.attach")}
          </ProgressButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
