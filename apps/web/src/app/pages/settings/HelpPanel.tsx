import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Section } from "@/components/parts/Section";
import { useSessionStore } from "@/stores/session";
import { HelpGuide } from "./help/HelpGuide";
import { HelpPage } from "./help/HelpPage";
import { useHelpTopic } from "./help/useHelpTopic";
import { HelpWords } from "./HelpWords";
import { PANEL_GROUPS } from "./panelLayout";

/**
 * Help and words: the help guide that Spark reads too (ADR 0127), then what the
 * abbreviations of the screens mean. A page of the guide stands alone, and what
 * was typed is still there on the way back. The keys are in Keyboard shortcuts.
 */
export function HelpPanel() {
  // Spark's words name the place that a page of the guide opens.
  const { t } = useTranslation([
    "settings",
    "common",
    "components",
    "directions-spark",
  ]);
  const role = useSessionStore((state) => state.session?.user.role);
  const [typed, setTyped] = useState("");
  const { topic, before, title } = useHelpTopic();
  if (role === undefined) return null;
  return (
    <div className={PANEL_GROUPS}>
      {topic === undefined ? (
        <>
          <HelpGuide
            role={role}
            typed={typed}
            onType={setTyped}
            opened={before?.group}
          />
          <Section title={t("common:shell.help.wordsTitle")}>
            <HelpWords />
          </Section>
        </>
      ) : (
        <HelpPage topic={topic} role={role} title={title} />
      )}
    </div>
  );
}
