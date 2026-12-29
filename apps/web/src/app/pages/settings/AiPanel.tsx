import { useTranslation } from "react-i18next";
import { ErrorPanel } from "@/components/common";
import { DemoBadge } from "@/components/common/DemoBadge";
import { StandIn } from "@/components/common/StandIn";
import { Section } from "@/components/parts/Section";
import {
  SettingFootnote,
  SettingList,
  SettingRow,
} from "@/components/parts/SettingRow";
import { useAiGetStatus } from "@/lib/api/generated/endpoints/ai/ai";
import { hasPermission, useSessionStore } from "@/stores/session";
import { AiProbeRow } from "./AiProbeRow";
import { AiUsageToday } from "./AiUsageToday";

/** While the server says which model answers: as large as the badge of the Mock AI. */
function ModelWait() {
  const { t } = useTranslation("settings");
  return (
    <>
      <span role="status" className="sr-only">
        {t("ai.model.loading")}
      </span>
      <StandIn className="rounded-(--radius-pill)">
        <DemoBadge kind="mockAi" />
      </StandIn>
    </>
  );
}

/**
 * The AI: which model answers, what it may see, and for the system admin a
 * test of the connection. The provider and model are set on the server, so
 * this page only reads them. The status and the test fail independently.
 */
export function AiPanel() {
  const { t } = useTranslation("settings");
  const session = useSessionStore((state) => state.session);
  const status = useAiGetStatus();
  const canProbe = hasPermission(session, "settings.manage");
  const current = status.data?.data;

  return (
    <Section title={t("ai.title")} intro={t("ai.intro")}>
      <SettingList>
        {status.isPending || current ? (
          <SettingRow
            label={t("ai.model.label")}
            waiting={!current}
            description={
              current?.mock === false
                ? t("ai.model.real", { model: current.model })
                : t("ai.model.mock")
            }
            control={
              !current ? (
                <ModelWait />
              ) : current.mock ? (
                <DemoBadge kind="mockAi" />
              ) : undefined
            }
            value={
              current?.mock === false
                ? t(`ai.providers.${current.provider}`, {
                    defaultValue: current.provider,
                  })
                : undefined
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
        {/* The synthetic-data promise is true only of the mock. For a live
            provider the page cannot read the server's policy, so it says who decides. */}
        <SettingRow
          label={t("ai.sees.label")}
          waiting={status.isPending}
          description={
            current?.mock
              ? t("ai.sees.description")
              : t("ai.sees.descriptionLive")
          }
        />
        {canProbe ? <AiUsageToday /> : null}
        {canProbe ? <AiProbeRow /> : null}
      </SettingList>
      {canProbe ? (
        <SettingFootnote late>{t("ai.probe.footnote")}</SettingFootnote>
      ) : null}
    </Section>
  );
}
