import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { DataTable } from "@/components/common";
import { ApiError } from "@/lib/api/errors";
import { useAuditViewerList } from "@/lib/api/generated/endpoints/audit/audit";
import { AuditFilters } from "./AuditFilters";
import { useAuditColumns } from "./auditColumns";
import { toListRequest, useAuditQuery } from "./auditQuery";

/** How many events match, or that nobody knows yet, or that nobody can say. */
export type LogTotal = number | "waiting" | undefined;

/**
 * The audit log: P-12's data table over `GET /audit/events`. Paging and
 * filters are the server's. There is no export here (it is area 4's later
 * story), so the table is given no export options.
 */
export function AuditLogTable({
  onTotal,
}: {
  /** Told how many events match, from this table's own request, for the page's head. */
  onTotal?: (total: LogTotal) => void;
}) {
  const { t } = useTranslation("audit");
  const { query, setQuery, openEvent } = useAuditQuery();
  const { params, problem } = toListRequest(query);
  const columns = useAuditColumns(openEvent, params.around);
  const list = useAuditViewerList(params, {
    query: { enabled: !problem, placeholderData: (previous) => previous },
  });

  // The count in the page's title row must not blink out while a new filter
  // or page loads: keep the last answer, and drop it only on a bad filter or
  // a failed request. Until the first answer there is none to keep.
  const lastTotal = useRef<LogTotal>("waiting");
  if (problem || list.isError) lastTotal.current = undefined;
  else if (list.data) lastTotal.current = list.data.meta.total;
  const total = problem ? undefined : list.data?.meta.total;
  const reported = lastTotal.current;
  useEffect(() => {
    onTotal?.(reported);
  }, [onTotal, reported]);

  const forbidden =
    list.error instanceof ApiError && list.error.code === "FORBIDDEN";
  const status = problem
    ? "ready"
    : list.isPending
      ? "loading"
      : forbidden
        ? "forbidden"
        : list.isError
          ? "error"
          : "ready";

  return (
    <div className="space-y-s1">
      <p className="text-sm text-muted-foreground">{t("filters.searchHint")}</p>
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`filters.problems.${problem}`)}
        </p>
      ) : null}
      <DataTable
        tableId="audit-log"
        caption={t("table.caption")}
        columns={columns}
        rows={problem ? [] : (list.data?.data ?? [])}
        total={total ?? 0}
        query={query}
        onQueryChange={setQuery}
        rowKey={(row) => row.id}
        status={status}
        error={list.error}
        onRetry={() => void list.refetch()}
        filterSlot={({ filters, setFilter }) => (
          <AuditFilters filters={filters} setFilter={setFilter} />
        )}
        empty={{
          title: t("table.emptyTitle"),
          description: t("table.emptyDescription"),
        }}
      />
    </div>
  );
}
