import type { MyPicture } from "@orderpilot/shared";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { UserAvatar, type ImageStatus } from "@/components/parts/UserAvatar";
import { hasPermission, useSessionStore } from "@/stores/session";

/**
 * The picture that waits for review, drawn to its owner, with the button that
 * takes it back. The avatar above it keeps showing what everybody else sees.
 * The owner is told that an AI tool looked at it when one did, and never what
 * it said.
 */
export function WaitingPicture({
  picture,
  removeAction,
}: {
  picture: NonNullable<MyPicture["pending"]>;
  removeAction: ReactNode;
}) {
  const { t } = useTranslation("settings");
  const session = useSessionStore((state) => state.session);
  const [status, setStatus] = useState<ImageStatus>("idle");
  return (
    <div className="flex flex-wrap items-center gap-s3 border-t border-border pt-s3">
      {/* As wide as the avatar above it, so that the words of both share a left
          edge. */}
      <div className="flex w-20 shrink-0 justify-center">
        <UserAvatar
          name={session?.user.displayName ?? ""}
          pictureId={picture.id}
          className="size-16"
          textClassName="fs-18"
          onImageStatus={setStatus}
        />
      </div>
      <div className="fs-14 min-w-0 flex-[1_1_11rem]">
        <p className="font-medium">{t("account.picture.pendingTitle")}</p>
        <div className="max-w-prose text-muted-foreground">
          <p>{t("account.picture.pendingBody")}</p>
          {picture.ai.status === "CHECKED" ? (
            <p>{t("account.picture.aiLooked")}</p>
          ) : null}
          {/* A reviewer may review pictures, but never their own. */}
          {hasPermission(session, "users.manage") ? (
            <p>{t("account.picture.pendingOwnReviewer")}</p>
          ) : null}
          {status === "error" ? <p>{t("account.picture.loadFailed")}</p> : null}
        </div>
      </div>
      {removeAction}
    </div>
  );
}
