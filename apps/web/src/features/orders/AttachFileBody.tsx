import { Loader2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Alert, AlertAction, AlertTitle } from "@/components/kit/Alert";
import { FileDropzone } from "@/components/kit/FileDropzone";
import { Button } from "@/components/ui/button";
import { TraceLine } from "@/features/directions/screens/upload/TraceLine";
import {
  OriginQuestion,
  type Origin,
} from "@/features/directions/screens/upload/OriginQuestion";
import { UploadOutcome } from "@/features/directions/screens/upload/UploadOutcome";
import type { SendState } from "@/features/directions/screens/upload/useDocumentUpload";
import {
  ACCEPT,
  maxMbOf,
  type Refusal,
} from "@/features/directions/screens/upload/uploadRules";
import { describeError } from "@/lib/errors";
import type { AttachState } from "./useAttachFile";

interface AttachFileBodyProps {
  file: File | null;
  origin: Origin | null;
  /** Why the last file was not taken, before anything was sent. */
  refusal: { reason: Refusal; name: string } | null;
  upload: SendState;
  attach: AttachState;
  busy: boolean;
  onFile: (file: File | null) => void;
  onFiles: (files: readonly File[]) => void;
  onOrigin: (origin: Origin) => void;
  onRetry: () => void;
}

/**
 * What the Attach dialog holds: the drop zone, the statement of what the file
 * is, and what became of the last try. The upload's own answers are the Upload
 * screen's (its words and its trace line); the link's answers are worded here
 * from a code, and a refusal never shows the server's sentence.
 */
export function AttachFileBody({
  file,
  origin,
  refusal,
  upload,
  attach,
  busy,
  onFile,
  onFiles,
  onOrigin,
  onRetry,
}: AttachFileBodyProps) {
  const { t } = useTranslation("orders");
  const { t: tc } = useTranslation("common");
  return (
    <div className="space-y-s3">
      {file === null ? (
        <FileDropzone
          title={t("attachments.dialog.dropTitle")}
          draggingTitle={t("attachments.dialog.dropping")}
          hint={t("attachments.dialog.limits", {
            pdf: maxMbOf("pdf"),
            image: maxMbOf("png"),
            xlsx: maxMbOf("xlsx"),
            csv: maxMbOf("csv"),
          })}
          chooseLabel={t("attachments.dialog.choose")}
          inputLabel={t("attachments.dialog.inputLabel")}
          accept={ACCEPT}
          onFiles={onFiles}
        />
      ) : (
        <div className="flex items-center justify-between gap-s2 rounded-md border p-s2 text-sm">
          <p className="min-w-0 break-words">
            <span className="font-medium">{file.name}</span>{" "}
            <span className="numeral text-muted-foreground">
              {t("attachments.dialog.sizeKb", {
                size: Math.max(1, Math.round(file.size / 1024)),
              })}
            </span>
          </p>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="pointer-coarse:size-11"
            aria-label={t("attachments.dialog.remove", { name: file.name })}
            disabled={busy}
            onClick={() => {
              onFile(null);
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      )}
      {refusal ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`attachments.dialog.refused.${refusal.reason}`, {
            name: refusal.name,
          })}
        </p>
      ) : null}
      <OriginQuestion value={origin} onChange={onOrigin} disabled={busy} />
      <UploadOutcome state={upload} onRetry={onRetry} />
      {attach.phase === "attaching" ? (
        <p
          role="status"
          className="flex items-center gap-2 text-sm text-muted-foreground"
        >
          <Loader2
            aria-hidden="true"
            className="size-4 motion-safe:animate-spin"
          />
          {t("attachments.dialog.attaching")}
        </p>
      ) : null}
      {attach.phase === "refused" || attach.phase === "failed" ? (
        <Alert variant="destructive">
          <AlertTitle>
            {attach.phase === "refused"
              ? t(`attachments.dialog.refusals.${attach.code}`)
              : t("attachments.dialog.failed")}
          </AlertTitle>
          <p className="col-start-2 text-sm">
            {attach.phase === "refused" && attach.code === "document_not_found"
              ? null
              : t("attachments.dialog.stored")}
          </p>
          {attach.phase === "failed" ? (
            <p className="col-start-2 text-sm">
              {describeError(attach.error, tc).message}
            </p>
          ) : null}
          <TraceLine traceId={describeError(attach.error, tc).traceId} />
          {attach.phase === "failed" ? (
            <AlertAction>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="pointer-coarse:h-11"
                onClick={onRetry}
              >
                {t("attachments.dialog.retry")}
              </Button>
            </AlertAction>
          ) : null}
        </Alert>
      ) : null}
    </div>
  );
}
