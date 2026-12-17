import { useTranslation } from "react-i18next";
import { Section } from "@/components/parts/Section";
import { PANEL_GROUPS } from "./panelLayout";
import { HelpWords } from "./HelpWords";

/**
 * Help and words: what the abbreviations of the screens mean. It used to be a
 * panel over the page, and moved here so that it opens like any other page of
 * Settings. The keys are in Keyboard shortcuts.
 */
export function HelpPanel() {
  const { t } = useTranslation(["common", "components"]);
  return (
    <div className={PANEL_GROUPS}>
      <Section title={t("common:shell.help.wordsTitle")}>
        <HelpWords />
      </Section>
    </div>
  );
}
