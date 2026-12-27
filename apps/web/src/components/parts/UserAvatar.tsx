import {
  profilePictureImagePath,
  type PersonAvailability,
} from "@orderpilot/shared";
import { AvailabilityDot } from "@/components/kit/availability-picker/AvailabilityDot";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initials } from "@/lib/initials";
import { cn } from "@/lib/utils";

// The name is always written beside an avatar, so the picture adds nothing a
// screen reader needs: an empty alt says so. It is a constant because the text
// check in i18n.test.ts reads any literal alt as text, even an empty one.
const DECORATIVE = "";

export type ImageStatus = "idle" | "loading" | "loaded" | "error";

/**
 * The sizes a person's circle is drawn at, in pixels: 36 in the side panel and
 * wherever else a name stands beside it, 64 for a picture that waits, 80 on the
 * profile card.
 */
export type AvatarSize = 36 | 64 | 80;

// The ring is the box's own border, so it stays in forced colours, and the
// padding is the gap between it and what it holds. At 36 px the letters are 12:
// at 14 the availability's dot came within a hair of a wide pair, such as WW
// (availability.spec.ts measures it).
const LOOK: Readonly<Record<AvatarSize, { circle: string; letters: string }>> =
  {
    36: { circle: "size-9 p-px", letters: "fs-12" },
    64: { circle: "size-16 p-0.5", letters: "fs-20" },
    80: { circle: "size-20 p-[3px]", letters: "fs-28" },
  };

interface UserAvatarProps {
  name: string;
  /** The id of an approved picture. Pass a pending one only where the viewer is its owner or a reviewer: the server answers 404 to anyone else. */
  pictureId?: string | null;
  size?: AvatarSize;
  /** Tells the caller when the picture loaded or failed, so a card can say so in words. */
  onImageStatus?: (status: ImageStatus) => void;
  /**
   * Someone's availability, read-only, from a lookup (ADR 0070). `label` is the
   * words for assistive technology, such as "Availability: Do not disturb";
   * the caller supplies them, so the part holds none. Only Focusing and Do not
   * disturb are drawn: Available is the default, and a mark beside every name
   * would say that the person is ready, which OrderPilot cannot know.
   */
  availability?: { value: PersonAvailability; label: string } | null;
  /** Draw Available too. Only for the person's own avatar. */
  showAvailable?: boolean;
}

/**
 * A person's approved picture, or their initials while it loads, when it
 * fails, and when there is none, in the same ring. It is decoration: the name
 * is beside it.
 */
export function UserAvatar({
  name,
  pictureId,
  size = 36,
  onImageStatus,
  availability,
  showAvailable = false,
}: UserAvatarProps) {
  const avatar = (
    <Avatar
      className={cn("border-2 border-(--avatar-ring)", LOOK[size].circle)}
      aria-hidden="true"
    >
      {pictureId ? (
        <AvatarImage
          src={profilePictureImagePath(pictureId)}
          alt={DECORATIVE}
          onLoadingStatusChange={onImageStatus}
          className="rounded-full"
        />
      ) : null}
      <AvatarFallback
        className={cn(
          "bg-(--avatar-fill) font-semibold text-(--avatar-foreground)",
          LOOK[size].letters,
        )}
      >
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
  const shown =
    availability && (availability.value !== "AVAILABLE" || showAvailable)
      ? availability
      : null;
  if (!shown) return avatar;
  // The dot is outside Radix's Avatar, which clips to its circle, and the
  // words are outside its aria-hidden root, so a screen reader reads them.
  return (
    <span
      className="relative inline-flex shrink-0"
      data-availability={shown.value}
    >
      {avatar}
      <AvailabilityDot
        value={shown.value}
        className="absolute top-[10%] left-[90%] -translate-x-1/2 -translate-y-1/2"
        style={{
          inlineSize: "clamp(14px, 36%, 24px)",
          blockSize: "auto",
          aspectRatio: "1",
        }}
      />
      <span className="sr-only">{shown.label}</span>
    </span>
  );
}
