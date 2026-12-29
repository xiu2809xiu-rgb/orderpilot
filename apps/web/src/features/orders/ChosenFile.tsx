import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ProgressBar } from "@/components/common/ProgressBar";
import { Button } from "@/components/ui/button";
import { waitOfSending } from "@/features/directions/screens/upload/readingWait";
import type { SendState } from "@/features/directions/screens/upload/useDocumentUpload";
import { sizeText } from "@/lib/sizeText";
import { useLongerThan } from "@/lib/useLongerThan";

/** Most files are attached sooner, and the ring in the button is enough. */
const BAR_AFTER_MS = 400;

/**
 * The file that was chosen: its name, its size and the button that takes it out
 * again. When attaching it takes a while, a bar under it shows how much of it
 * has left, and then that it is being linked to the order.
 */
export function ChosenFile({
  file,
  upload,
  busy,
  onRemove,
}: {
  file: File;
  upload: SendState;
  /** Attach was pressed, and it is not done yet. */
  busy: boolean;
  onRemove: () => void;
}) {
  const { t } = useTranslation("orders");
  const { t: ti } = useTranslation("directions-intake");
  const slow = useLongerThan(busy, BAR_AFTER_MS);
  const wait = upload.phase === "sending" ? waitOfSending(upload) : null;
  return (
    <div className="space-y-s1 rounded-md border p-s2 text-sm">
      <div className="flex items-center justify-between gap-s2">
        <p className="min-w-0 break-words">
          <span className="font-medium">{file.name}</span>{" "}
          <span className="numeral text-muted-foreground">
            {sizeText(ti, file.size)}
          </span>
        </p>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="pointer-coarse:size-11"
          aria-label={t("attachments.dialog.remove", { name: file.name })}
          disabled={busy}
          onClick={onRemove}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      {slow ? (
        <ProgressBar
          label={t("attachments.dialog.progress", { name: file.name })}
          // Its file is the first of two parts, and the order the second.
          parts={2}
          value={(wait?.share ?? 1) * 50}
          valueText={
            wait?.count
              ? ti("wait.bytes", {
                  sent: sizeText(ti, wait.count.now),
                  size: sizeText(ti, wait.count.total),
                })
              : undefined
          }
          running
        />
      ) : null}
    </div>
  );
}
