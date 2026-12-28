import { useTranslation } from "react-i18next";
import { ProgressButton } from "@/components/common/ProgressButton";
import type { UsersList200DataItem } from "@/lib/api/generated/model";
import { ResetTwoStepDialog } from "./ResetTwoStepDialog";
import { UserHistoryDialog } from "./UserHistoryDialog";

/**
 * A user's row actions: their history, and Disable or Enable for someone who
 * manages users. Your own row has no Disable (#276): the server refuses it,
 * since someone else has to lock an administrator out, so it is not offered.
 * Reset two-step (#388) shows only where it can work: someone else's row, with
 * two-step on, where the server says a reset is available. The server still
 * refuses a reset it does not allow; hiding the button is not the control.
 */
export function UserRowActions({
  user,
  canManage,
  self,
  busy,
  changing,
  onToggle,
  resetAvailable,
  resetting,
  onReset,
}: {
  user: UsersList200DataItem;
  canManage: boolean;
  /** True on the signed-in person's own row. */
  self: boolean;
  /** A change is being sent, for this user or another. */
  busy: boolean;
  /** It is this user's. */
  changing: boolean;
  onToggle: (user: UsersList200DataItem) => void;
  /** The server's word on whether a two-step reset works here at all. */
  resetAvailable: boolean;
  resetting: boolean;
  onReset: (user: UsersList200DataItem, close: () => void) => void;
}) {
  const { t } = useTranslation("governance");
  return (
    <div className="flex items-center justify-end gap-1">
      <UserHistoryDialog userId={user.id} name={user.displayName} />
      {canManage && !self && user.twoStepOn === true && resetAvailable ? (
        <ResetTwoStepDialog user={user} busy={resetting} onConfirm={onReset} />
      ) : null}
      {canManage && !self ? (
        <ProgressButton
          variant="outline"
          size="xs"
          progress={changing ? "working" : "idle"}
          aria-disabled={busy}
          className="pointer-coarse:h-11 aria-disabled:pointer-events-none"
          aria-label={t(
            user.disabled ? "users.enableFor" : "users.disableFor",
            {
              name: user.displayName,
            },
          )}
          onClick={() => {
            onToggle(user);
          }}
        >
          {user.disabled ? t("users.enable") : t("users.disable")}
        </ProgressButton>
      ) : null}
    </div>
  );
}
