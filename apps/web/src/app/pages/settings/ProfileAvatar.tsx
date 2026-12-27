import type { Ref } from "react";
import { AvailabilityControl } from "@/components/kit/availability-picker/AvailabilityControl";
import { UserAvatar, type ImageStatus } from "@/components/parts/UserAvatar";
import type { UseAvailability } from "@/lib/useAvailability";

/**
 * The 80 px avatar of the profile card, with the button that sets the person's
 * availability over its corner. It is a button of its own, laid over the
 * avatar's ring where it is clear of the initials, and the card's "Change
 * availability" button opens the same menu (the Radix trigger is also the
 * menu's anchor, so there is only one).
 */
export function ProfileAvatar({
  name,
  pictureId,
  onImageStatus,
  availability,
  open,
  onOpenChange,
  onCloseAutoFocus,
  rootRef,
}: {
  name: string;
  pictureId: string | undefined;
  /** Tells the card when the picture loaded or failed, so it can say so in words. */
  onImageStatus: (status: ImageStatus) => void;
  availability: UseAvailability;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  rootRef: Ref<HTMLDivElement>;
}) {
  return (
    <div ref={rootRef} className="relative size-20 shrink-0">
      <UserAvatar
        name={name}
        pictureId={pictureId}
        onImageStatus={onImageStatus}
        size={80}
      />
      {availability.status === "ready" ? (
        <AvailabilityControl
          {...availability.controlProps}
          skin="ring"
          side="bottom"
          align="start"
          open={open}
          onOpenChange={onOpenChange}
          onCloseAutoFocus={onCloseAutoFocus}
          className="absolute top-[10%] left-[90%] -translate-x-1/2 -translate-y-1/2"
        />
      ) : null}
    </div>
  );
}
