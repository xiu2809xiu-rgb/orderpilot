import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorPanel } from "@/components/common";
import { Alert, AlertDescription } from "@/components/kit/Alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { myPictureKey, useMyPicture } from "@/lib/useMyPicture";
import { useSessionStore } from "@/stores/session";
import { ChoosePictureButton } from "./ChoosePictureButton";
import { PicturePreview } from "./PicturePreview";
import { PictureStatus } from "./PictureStatus";
import { usePictureUpload } from "./usePictureUpload";

// Only needed when someone takes a picture back.
const RemovePictureDialog = lazy(() =>
  import("./RemovePictureDialog").then((m) => ({
    default: m.RemovePictureDialog,
  })),
);

/**
 * What a person can do with their own profile picture: choose one, see what the
 * reviewer will see, send it, and take it back. A reviewer approves every
 * picture before it replaces the initials.
 *
 * It draws two things into the wrapping row of the profile card: its buttons,
 * beside the name, and under them a full row for what stands with the picture,
 * which is not there when there is nothing to say.
 */
export function PictureEditor({ imageFailed }: { imageFailed: boolean }) {
  const { t } = useTranslation("settings");
  const session = useSessionStore((state) => state.session);
  const { picture, query } = useMyPicture({ watch: true });
  const upload = usePictureUpload();
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState(false);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const limitNote = useRef<HTMLParagraphElement>(null);
  const hasPreview = upload.prepared !== null;
  const hadPreview = useRef(false);

  // The preview took focus when it came, and its focused button leaves with
  // it, sent or cancelled: focus goes back to the choose button. The last
  // allowed upload turns that button off, and a disabled button cannot hold
  // focus, so then it goes to the note that says why.
  useEffect(() => {
    if (!hasPreview && hadPreview.current) {
      if (chooseRef.current?.disabled === false) chooseRef.current.focus();
      else limitNote.current?.focus();
    }
    hadPreview.current = hasPreview;
  }, [hasPreview]);

  if (!session) return null;
  if (!picture) {
    return query.isPending ? (
      <div role="status" aria-busy="true">
        <span className="sr-only">{t("account.picture.loading")}</span>
        <Skeleton className="h-10 w-40" aria-hidden="true" />
      </div>
    ) : (
      <div className="w-full">
        <ErrorPanel
          error={query.error}
          onRetry={() => {
            void query.refetch();
          }}
        />
      </div>
    );
  }

  const { pending, approved, uploads } = picture;
  const live = pending ?? approved;
  const limitReached = uploads.used >= uploads.limit;
  const removeButton = live ? (
    <Button
      ref={removeRef}
      type="button"
      variant="outline"
      disabled={upload.phase === "sending"}
      onClick={() => {
        setRemoving(true);
      }}
    >
      <Trash2 aria-hidden="true" />
      {t("account.picture.remove")}
    </Button>
  ) : null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-s1">
        <ChoosePictureButton
          ref={chooseRef}
          upload={upload}
          another={live !== null}
          limitReached={limitReached}
        />
        {/* Beside the picture it takes back: the one that waits has its own row. */}
        {pending ? null : removeButton}
      </div>
      <div className="flex w-full flex-col gap-s3 empty:hidden">
        <PictureStatus
          picture={picture}
          imageFailed={imageFailed}
          removeAction={removeButton}
        />
        {limitReached ? (
          <p
            ref={limitNote}
            tabIndex={-1}
            className="fs-14 text-muted-foreground outline-none"
          >
            {t("account.picture.limitReached", { limit: uploads.limit })}
          </p>
        ) : null}
        {upload.choiceError ? (
          <Alert variant="destructive">
            <AlertDescription>
              {t(`account.picture.choiceErrors.${upload.choiceError}`)}
            </AlertDescription>
          </Alert>
        ) : null}
        <PicturePreview
          upload={upload}
          limit={uploads.limit}
          shared={session.demo}
        />
      </div>
      {live && removing ? (
        <Suspense fallback={null}>
          <RemovePictureDialog
            open={removing}
            onOpenChange={setRemoving}
            pictureId={live.id}
            waiting={pending !== null}
            onRemoved={(answer) => {
              queryClient.setQueryData(myPictureKey(session.user.id), {
                data: answer,
              });
            }}
            returnFocus={() =>
              removeRef.current?.isConnected
                ? removeRef.current
                : chooseRef.current
            }
          />
        </Suspense>
      ) : null}
    </>
  );
}
