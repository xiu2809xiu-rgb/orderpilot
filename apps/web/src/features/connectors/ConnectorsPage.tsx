import { Plug, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  DemoBadge,
  EmptyState,
  ErrorPanel,
  PageHeader,
  PermissionDenied,
  SectionCardSkeleton,
} from "@/components/common";
import { ApiError } from "@/lib/api/errors";
import { useConnectorsList } from "@/lib/api/generated/endpoints/connectors/connectors";
import { ConnectorCard } from "./ConnectorCard";
import { useCheckConnections } from "./useCheckConnections";

/** The links between OrderPilot and other systems: how each one is, and what is read through it. */
export default function ConnectorsPage() {
  const { t } = useTranslation("connectors");
  const query = useConnectorsList();
  const { checking, failures, check } = useCheckConnections();
  const connectors = query.data?.data ?? [];

  const header = (
    <PageHeader
      title={t("title")}
      description={t("description")}
      meta={
        connectors.some((c) => c.mock) ? <DemoBadge kind="synthetic" /> : null
      }
      primaryAction={{
        label: t("check.action"),
        icon: RefreshCw,
        onRun: () => {
          check(connectors.map((c) => c.key));
        },
        disabled: connectors.length === 0,
        busy: checking,
      }}
    />
  );

  if (query.isPending) {
    return (
      <>
        {header}
        <div role="status" aria-busy="true">
          <span className="sr-only">{t("loading")}</span>
          <SectionCardSkeleton />
        </div>
      </>
    );
  }
  if (query.isError) {
    const forbidden =
      query.error instanceof ApiError && query.error.code === "FORBIDDEN";
    return (
      <>
        {header}
        {forbidden ? (
          <PermissionDenied description={t("denied")} />
        ) : (
          <ErrorPanel
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        )}
      </>
    );
  }
  return (
    <>
      {header}
      {connectors.length === 0 ? (
        <EmptyState
          icon={Plug}
          title={t("empty.title")}
          description={t("empty.description")}
        />
      ) : (
        <div aria-busy={checking} className="space-y-s4">
          <p role="status" className="sr-only">
            {checking ? t("check.running") : ""}
          </p>
          {connectors.map((connector) => (
            <ConnectorCard
              key={connector.key}
              connector={connector}
              failure={failures.get(connector.key)}
            />
          ))}
        </div>
      )}
    </>
  );
}
