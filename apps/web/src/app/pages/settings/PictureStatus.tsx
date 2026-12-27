import type { MyPicture } from "@orderpilot/shared";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/kit/Alert";
import { WaitingPicture } from "./WaitingPicture";

/** With this few uploads left in the day, the card says how many. */
const FEW_LEFT = 2;

/**
 * What stands with the owner's picture, only when there is something to know:
 * that one waits for review, why a reviewer turned the last one down, that it
 * could not be drawn, or that the day's uploads are nearly used. A picture
 * that was approved says so by being there.
 */
export function PictureStatus({
  picture,
  imageFailed,
  removeAction,
}: {
  picture: MyPicture;
  /** The approved picture could not be drawn. */
  imageFailed: boolean;
  /** The button that takes the waiting picture back. */
  removeAction: ReactNode;
}) {
  const { t } = useTranslation("settings");
  const { pending, notice, uploads } = picture;
  const left = uploads.limit - uploads.used;
  return (
    <>
      {pending ? (
        <WaitingPicture
          // Another picture is another state: a failure to draw is not carried over.
          key={pending.id}
          picture={pending}
          removeAction={removeAction}
        />
      ) : null}
      {notice ? (
        <Alert variant="warning">
          <AlertTitle>{t(`account.picture.notice.${notice.kind}`)}</AlertTitle>
          <AlertDescription>
            <span>
              {t(`pictures.reasons.${notice.reasonCode}`, {
                defaultValue: t("pictures.reasons.other"),
              })}
            </span>
            {notice.note ? (
              <span>
                {t("account.picture.notice.note", { note: notice.note })}
              </span>
            ) : null}
            <span>{t("account.picture.notice.deleted")}</span>
          </AlertDescription>
        </Alert>
      ) : null}
      {imageFailed ? (
        <p className="fs-14 text-muted-foreground">
          {t("account.picture.loadFailed")}
        </p>
      ) : null}
      {left > 0 && left <= FEW_LEFT ? (
        <p className="fs-14 text-muted-foreground">
          {t("account.picture.left", { count: left })}
        </p>
      ) : null}
    </>
  );
}
