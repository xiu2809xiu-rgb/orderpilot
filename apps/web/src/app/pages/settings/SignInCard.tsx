import { lazy, Suspense, useState } from "react";
import { useTranslation } from "react-i18next";
import { ErrorPanel } from "@/components/common";
import { Section } from "@/components/parts/Section";
import { SettingList, SettingRow } from "@/components/parts/SettingRow";
import { ResetNotice } from "@/features/governance/ResetNotice";
import { Bone } from "../../shell/skeletons/Bone";
import { SignOutRow } from "./SignOutRow";
import { TwoStepCodesRow } from "./TwoStepCodesRow";
import { TwoStepMainRow } from "./TwoStepMainRow";
import type { TwoStepDialog } from "./twoStepRules";
import { useTwoStepStatus } from "./useTwoStepStatus";

// Each dialog is a chunk of its own, and the QR code with the setup one.
const TwoStepSetupDialog = lazy(() =>
  import("./TwoStepSetupDialog").then((m) => ({
    default: m.TwoStepSetupDialog,
  })),
);
const TwoStepDisableDialog = lazy(() =>
  import("./TwoStepDisableDialog").then((m) => ({
    default: m.TwoStepDisableDialog,
  })),
);
const TwoStepNewCodesDialog = lazy(() =>
  import("./TwoStepNewCodesDialog").then((m) => ({
    default: m.TwoStepNewCodesDialog,
  })),
);

/**
 * How a person signs in, and out: two-step verification with its recovery
 * codes, and Sign out on this device. The state of two-step comes from the
 * server, and signing out never waits for it: its row is there while the state
 * loads and when it cannot be read.
 */
export function SignInCard() {
  const { t } = useTranslation("settings");
  const status = useTwoStepStatus();
  const [dialog, setDialog] = useState<TwoStepDialog>(null);
  const data = status.data;
  const close = () => {
    setDialog(null);
  };

  return (
    <Section title={t("account.signIn.title")}>
      {data ? (
        <ResetNotice
          status={data}
          onTurnOn={() => {
            setDialog("setup");
          }}
        />
      ) : null}
      <SettingList>
        {data ? (
          <>
            <TwoStepMainRow status={data} open={setDialog} />
            <TwoStepCodesRow status={data} open={setDialog} />
          </>
        ) : status.isPending ? (
          <SettingRow
            label={t("account.twoStep.row.label")}
            waiting
            control={
              <div role="status">
                <span className="sr-only">{t("account.twoStep.loading")}</span>
                <Bone className="h-9 w-32 pointer-coarse:h-11" />
              </div>
            }
          />
        ) : (
          <li className="pb-s3">
            <ErrorPanel
              error={status.error}
              onRetry={() => {
                void status.refetch();
              }}
            />
          </li>
        )}
        <SignOutRow />
      </SettingList>
      {dialog === "setup" ? (
        <Suspense fallback={null}>
          <TwoStepSetupDialog
            onClose={close}
            demoSkips={data?.demoSignInSkips ?? false}
          />
        </Suspense>
      ) : null}
      {dialog === "disable" ? (
        <Suspense fallback={null}>
          <TwoStepDisableDialog onClose={close} />
        </Suspense>
      ) : null}
      {dialog === "codes" ? (
        <Suspense fallback={null}>
          <TwoStepNewCodesDialog onClose={close} />
        </Suspense>
      ) : null}
    </Section>
  );
}
