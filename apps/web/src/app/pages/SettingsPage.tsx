import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { PermissionDenied } from "@/components/common";
import { PageHeader } from "@/components/parts/PageHeader";
import { useSessionStore } from "@/stores/session";
import { AccountPanel } from "./settings/AccountPanel";
import { AiPanel } from "./settings/AiPanel";
import { AppearancePanel } from "./settings/AppearancePanel";
import { ControlsPanel } from "./settings/ControlsPanel";
import { HealthPanel } from "./settings/HealthPanel";
import { HelpPanel } from "./settings/HelpPanel";
import { PictureReviewPanel } from "./settings/PictureReviewPanel";
import { PrivacyPanel } from "./settings/PrivacyPanel";
import type { SectionId } from "./settings/sections";
import { SettingsNav } from "./settings/SettingsNav";
import { ShortcutsPanel } from "./settings/ShortcutsPanel";
import { useSettingsSection } from "./settings/useSettingsSection";

const PANELS: Record<SectionId, ComponentType> = {
  account: AccountPanel,
  privacy: PrivacyPanel,
  appearance: AppearancePanel,
  ai: AiPanel,
  shortcuts: ShortcutsPanel,
  help: HelpPanel,
  controls: ControlsPanel,
  health: HealthPanel,
  pictures: PictureReviewPanel,
};

/**
 * Settings, as in the products people already know: a card with the list of
 * sections and one section at a time beside it, as wide as the page. What the
 * role may not open is not listed, and a stale link to it says so instead of
 * landing somewhere else. Nothing here has a Save button: a choice applies at
 * once.
 */
export function SettingsPage() {
  // Loaded here so that no card has to wait for them: the governance words are
  // for the access card's fallback, and Spark's for the help guide's buttons.
  const { t } = useTranslation([
    "common",
    "settings",
    "governance",
    "directions-spark",
  ]);
  const session = useSessionStore((state) => state.session);
  const section = useSettingsSection();
  const allowed = section.visible(session);
  const Panel = PANELS[section.id];
  return (
    <div className="dx-sheet dx-page">
      <PageHeader title={t("common:settings.title")} showDate={false} />
      <div className="grid gap-s3 md:grid-cols-[15rem_minmax(0,1fr)]">
        <SettingsNav session={session} current={allowed ? section.id : null} />
        <div className="min-w-0">
          {allowed ? (
            <>
              <p className="sr-only" role="status">
                {t("settings:nav.showing", {
                  section: t(`settings:nav.sections.${section.id}`),
                })}
              </p>
              <Panel />
            </>
          ) : (
            <PermissionDenied
              description={t("settings:nav.deniedDescription")}
            />
          )}
        </div>
      </div>
    </div>
  );
}
