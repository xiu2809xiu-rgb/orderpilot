import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { PictureRefusalAlert } from "./PictureRefusalAlert";
import type { PictureUpload } from "./usePictureUpload";

/**
 * The step before a picture is sent: what the reviewer will see, and the few
 * things a person has to know at that moment and nowhere else: what leaves
 * the device, who looks at it, and that an AI tool never decides. Focus moves
 * to its heading when it comes; where it goes afterwards is its owner's.
 */
export function PicturePreview({
  upload,
  limit,
  shared,
}: {
  upload: PictureUpload;
  limit: number;
  /** A demo account: everybody who signs in as the role is the owner. */
  shared: boolean;
}) {
  const { t } = useTranslation("settings");
  const heading = useRef<HTMLHeadingElement>(null);
  const { phase, prepared, refusal } = upload;
  const hasPreview = prepared !== null;

  useEffect(() => {
    if (hasPreview) heading.current?.focus();
  }, [hasPreview]);

  if (!prepared) {
    return phase === "preparing" ? (
      <div
        aria-hidden="true"
        className="size-32 animate-pulse rounded-md bg-accent motion-reduce:animate-none"
      />
    ) : null;
  }
  const sending = phase === "sending";
  const busy = sending || phase === "preparing";
  return (
    <div className="flex flex-wrap items-start gap-s3 border-t border-border pt-s3">
      <img
        src={prepared.dataUrl}
        alt={t("account.picture.previewAlt")}
        className="size-32 shrink-0 rounded-md border border-border object-cover"
      />
      <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-s2">
        <h3
          ref={heading}
          tabIndex={-1}
          className="fs-16 font-semibold outline-none"
        >
          {t("account.picture.previewTitle")}
        </h3>
        <div className="fs-14 max-w-prose text-muted-foreground">
          <p>{t("account.picture.previewDevice")}</p>
          <p>{t("account.picture.previewReview")}</p>
          {shared ? <p>{t("account.picture.previewShared")}</p> : null}
        </div>
        {refusal === null ? null : (
          <PictureRefusalAlert refusal={refusal} limit={limit} />
        )}
        <div className="flex flex-wrap items-center gap-s1">
          <Button
            type="button"
            aria-busy={sending}
            disabled={busy}
            onClick={() => void upload.send()}
          >
            {sending ? t("account.picture.sending") : t("account.picture.send")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={upload.reset}
          >
            {t("account.picture.cancel")}
          </Button>
        </div>
      </div>
    </div>
  );
}
