import { LogOut } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSignOut } from "@/app/shell/useSignOut";
import { ProgressButton } from "@/components/common/ProgressButton";
import { SettingRow } from "@/components/parts/SettingRow";
import { QUIET_DESTRUCTIVE } from "./quietDestructive";

/** Signing out, from the page where a person looks for it. It asks first when a form has unsaved changes. */
export function SignOutRow() {
  const { t } = useTranslation("settings");
  const { requestSignOut, signingOut, dialog } = useSignOut();
  return (
    <SettingRow
      label={t("account.session.label")}
      description={t("account.session.description")}
      control={({ descriptionId }) => (
        <>
          <ProgressButton
            variant="outline"
            className={QUIET_DESTRUCTIVE}
            onClick={requestSignOut}
            progress={signingOut ? "working" : "idle"}
            aria-describedby={descriptionId}
          >
            <LogOut aria-hidden="true" />
            {t("account.session.button")}
          </ProgressButton>
          {dialog}
        </>
      )}
    />
  );
}
