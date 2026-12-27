import { ImageUp } from "lucide-react";
import { useRef, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { CHOOSABLE_TYPES } from "@/lib/pictures/prepare-picture";
import type { PictureUpload } from "./usePictureUpload";

/**
 * The button that opens the file window. The file field is hidden and a real
 * button opens it, so choosing is reached with Tab, Enter and Space.
 */
export function ChoosePictureButton({
  upload,
  another,
  limitReached,
  ref,
}: {
  upload: PictureUpload;
  /** "Choose another" when a picture is already there, "Choose a picture" when none is. */
  another: boolean;
  /** All the uploads of the day are used. */
  limitReached: boolean;
  ref: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation("settings");
  const input = useRef<HTMLInputElement>(null);
  const busy = upload.phase === "preparing" || upload.phase === "sending";
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={CHOOSABLE_TYPES.join(",")}
        hidden
        data-testid="picture-file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // The same file chosen twice must still fire a change.
          event.target.value = "";
          if (file) void upload.choose(file);
        }}
      />
      <p role="status" className="sr-only">
        {upload.phase === "preparing" ? t("account.picture.preparing") : ""}
        {upload.phase === "sending" ? t("account.picture.sending") : ""}
      </p>
      <Button
        ref={ref}
        type="button"
        variant="outline"
        disabled={busy || limitReached}
        onClick={() => input.current?.click()}
      >
        <ImageUp aria-hidden="true" />
        {another
          ? t("account.picture.chooseAnother")
          : t("account.picture.choose")}
      </Button>
    </>
  );
}
