import type { TwoStepStatus } from "@orderpilot/shared";
import { KeyRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SettingRow } from "@/components/parts/SettingRow";
import { Button } from "@/components/ui/button";
import { FEW_CODES, type TwoStepDialog } from "./twoStepRules";

/**
 * How many recovery codes are left, and the button that makes new ones. Only
 * while two-step is on. When few are left the same line says so and asks for
 * new ones, so nothing is said twice.
 */
export function TwoStepCodesRow({
  status,
  open,
}: {
  status: TwoStepStatus;
  open: (dialog: TwoStepDialog) => void;
}) {
  const { t } = useTranslation("settings");
  if (status.state !== "on" || status.recoveryCodesLeft === null) return null;
  const few = status.recoveryCodesLeft <= FEW_CODES;
  return (
    <SettingRow
      label={t("account.twoStep.recovery.label")}
      description={t(
        few ? "account.twoStep.recovery.low" : "account.twoStep.recovery.left",
        { count: status.recoveryCodesLeft },
      )}
      descriptionTone={few ? "warning" : "quiet"}
      control={({ descriptionId }) => (
        <Button
          variant="outline"
          aria-describedby={descriptionId}
          onClick={() => {
            open("codes");
          }}
        >
          <KeyRound aria-hidden="true" />
          {t("account.twoStep.recovery.make")}
        </Button>
      )}
    />
  );
}
