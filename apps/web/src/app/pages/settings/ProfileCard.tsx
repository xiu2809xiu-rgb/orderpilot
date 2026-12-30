import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingList } from "@/components/parts/SettingRow";
import type { ImageStatus } from "@/components/parts/UserAvatar";
import { useAvailability } from "@/lib/useAvailability";
import { useMyPicture } from "@/lib/useMyPicture";
import { useSessionStore } from "@/stores/session";
import { AvailabilityRow } from "./AvailabilityRow";
import { PictureEditor } from "./PictureEditor";
import { ProfileAvatar } from "./ProfileAvatar";

/**
 * Who is signed in: the name first, and beside it the two things a person sets
 * about themselves, their picture and their availability. The name and email
 * are not editable here: the last card of the section says who sets them.
 */
export function ProfileCard() {
  const { t } = useTranslation(["settings", "common"]);
  const session = useSessionStore((state) => state.session);
  const { picture } = useMyPicture();
  const availability = useAvailability();
  const [open, setOpen] = useState(false);
  const [imageStatus, setImageStatus] = useState<ImageStatus>("idle");
  const avatar = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Which control opened the menu, so focus goes back to that one (WCAG 2.4.3).
  const openedByButton = useRef(false);
  if (!session) return null;

  // The 320 px card is tall: bring the ring to the middle of the screen first,
  // so the menu is never placed against an anchor that is off screen.
  function openFromButton() {
    avatar.current?.scrollIntoView({ block: "center" });
    openedByButton.current = true;
    setOpen(true);
  }
  const { user } = session;
  const approved = picture?.approved?.id;
  return (
    <section
      aria-label={t("account.profile")}
      className="dx-card dx-card-work flex min-w-0 flex-col gap-s3 p-(--dx-card-pad)"
    >
      <div className="flex flex-wrap items-center gap-s3">
        <ProfileAvatar
          name={user.displayName}
          pictureId={approved}
          onImageStatus={setImageStatus}
          availability={availability}
          open={open}
          rootRef={avatar}
          onOpenChange={(next) => {
            if (next) openedByButton.current = false;
            setOpen(next);
          }}
          onCloseAutoFocus={(event) => {
            if (!openedByButton.current) return;
            openedByButton.current = false;
            event.preventDefault();
            button.current?.focus();
          }}
        />
        <div className="min-w-0 flex-[1_1_11rem]">
          <h2 className="fs-20 font-semibold break-words">
            {user.displayName}
          </h2>
          <p className="fs-14">{t(`common:roles.${user.role}`)}</p>
          <p className="fs-14 break-words text-muted-foreground">
            {user.email}
          </p>
        </div>
        <PictureEditor
          // The avatar reports nothing when its picture goes, so a failure
          // outlives the picture it was about unless it is read only while one is shown.
          imageFailed={approved !== undefined && imageStatus === "error"}
        />
      </div>
      <SettingList className="border-t border-border pt-s3">
        <AvailabilityRow
          availability={availability}
          open={open}
          onChange={openFromButton}
          buttonRef={button}
        />
      </SettingList>
      {session.demo ? (
        <p className="fs-12 max-w-prose text-muted-foreground">
          {t("account.shared")}
        </p>
      ) : null}
    </section>
  );
}
