import { useTranslation } from "react-i18next";
import type { ConnectorSummary } from "@orderpilot/shared";
import {
  DemoBadge,
  RelativeTime,
  SectionCard,
  StatusBadge,
} from "@/components/common";
import { describeError } from "@/lib/errors";
import { ConnectorKinds } from "./ConnectorKinds";
import { STATUS_KEY, STATUS_TONE } from "./connectorStatus";

function Moment({ label, value }: { label: string; value: string | null }) {
  const { t } = useTranslation("connectors");
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">
        {value === null ? t("never") : <RelativeTime value={value} />}
      </dd>
    </div>
  );
}

/** One connector: who it is, how it is, when it last answered, and what is read through it. */
export function ConnectorCard({
  connector,
  failure,
}: {
  connector: ConnectorSummary;
  /** Why the last check of this connector failed, when it did. */
  failure?: unknown;
}) {
  const { t } = useTranslation("connectors");
  const { t: common } = useTranslation("common");
  const shown = failure === undefined ? null : describeError(failure, common);
  return (
    <SectionCard
      title={connector.label}
      description={t(`source.${connector.source}`)}
      actions={connector.mock ? <DemoBadge kind="mock" /> : null}
    >
      <div className="space-y-s4">
        <div className="flex flex-wrap items-center gap-x-s3 gap-y-2">
          <StatusBadge tone={STATUS_TONE[connector.status]}>
            {t(STATUS_KEY[connector.status])}
          </StatusBadge>
          {connector.detail ? (
            <span className="text-sm text-muted-foreground">
              {connector.detail}
            </span>
          ) : null}
        </div>
        <dl className="grid gap-s3 text-sm sm:grid-cols-2">
          <Moment label={t("answered")} value={connector.answeredAt} />
          <Moment label={t("checked")} value={connector.checkedAt} />
        </dl>
        <p className="max-w-prose text-sm text-muted-foreground">
          {t("answeredNote")}
        </p>
        <p className="text-sm">
          <span className="text-muted-foreground">{t("writes.label")} </span>
          <span className="font-medium">{t(`writes.${connector.writes}`)}</span>
        </p>
        {shown ? (
          <p role="alert" className="text-sm text-destructive">
            {t("check.failed", { reason: shown.message })}
            {shown.traceId ? ` ${t("check.trace", { id: shown.traceId })}` : ""}
          </p>
        ) : null}
        <ConnectorKinds kinds={connector.kinds} />
      </div>
    </SectionCard>
  );
}
