import { SPR_SORT_COLUMNS, type SprRow } from "@orderpilot/shared";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  apiParams,
  maskedColumnReason,
  useUrlQuery,
  type MaskReason,
  type TableQuery,
} from "@/components/common";
import { PHONE } from "@/components/common/data-table/cells";
import { ListPage, type ListAction } from "@/components/list-page";
import { useMasterDataFilters } from "@/lib/api/generated/endpoints/master-data/master-data";
import { sprsList, useSprsList } from "@/lib/api/generated/endpoints/sprs/sprs";
import type { SprsListParams } from "@/lib/api/generated/model";
import { useCountInStep } from "@/lib/useCountInStep";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { hasPermission, useSessionStore } from "@/stores/session";
import { sprPath, WAITING_SPRS_API } from "./addresses";
import { sprColumns } from "./sprColumns";
import { SPR_FILTERS, sprFilters } from "./sprFilters";

const ACTIONS: readonly ListAction<SprRow>[] = [
  { id: "export", kind: "export", permission: "spr.read" },
  { id: "print", kind: "print", permission: "spr.read" },
];

/** Whether the page shows the SPRs that wait for an approver and nothing else narrows them. */
const isWaitingPage = ({ search, filters }: TableQuery): boolean =>
  search === "" &&
  filters.state === "with-approvers" &&
  Object.keys(filters).length === 1;

/**
 * Every stock purchase requisition: where it stands, who holds it and since
 * when. Without a sort of the person's own, the server puts the ones that wait
 * first, the longest wait on top, so what is ordered never hides them. It only
 * reads: an SPR is raised and decided on its own page, and its vendor PO is
 * marked as placed under My tasks.
 */
export default function SprsPage() {
  const { t } = useTranslation(["sprs", "components", "list-page"]);
  const session = useSessionStore((state) => state.session);
  const [asked, setQuery] = useUrlQuery(SPR_FILTERS, { pageSize: 25 });
  // Why this role sees no amounts, as the last rows said it. The server takes no
  // notice of a sort by an amount that is hidden, so the first request may ask for it.
  const [amountReason, setAmountReason] = useState<MaskReason | null>(null);
  const query = useMemo<TableQuery>(
    () =>
      amountReason !== null && asked.sort?.columnId === "amount"
        ? { ...asked, sort: null }
        : asked,
    [asked, amountReason],
  );
  const params: SprsListParams = apiParams(query, SPR_SORT_COLUMNS);
  const list = useSprsList(params, {
    query: { placeholderData: (previous) => previous },
  });
  const rows = list.data?.data ?? [];
  if (rows.length > 0) {
    const reason = maskedColumnReason(rows.map((row) => row.amount));
    if (reason !== amountReason) setAmountReason(reason);
  }
  const meta = list.data?.meta;
  useCountInStep(
    WAITING_SPRS_API,
    list,
    meta && isWaitingPage(query) && !list.isPlaceholderData
      ? { total: meta.total - meta.samples, samples: meta.samples }
      : undefined,
  );
  const choices = useMasterDataFilters({
    query: { enabled: hasPermission(session, "orders.read") },
  }).data?.data;
  const onPhone = useMediaQuery(PHONE);
  const columns = useMemo(
    () => sprColumns(t, amountReason, onPhone),
    [t, amountReason, onPhone],
  );
  const filters = useMemo(() => sprFilters(t, choices), [t, choices]);

  return (
    <ListPage
      // A phone has its own choice of columns: those of a laptop would stand cut
      // off beside the one cell that a row has there.
      tableId={onPhone ? "sprs-phone" : "sprs"}
      title={t("title")}
      caption={t("description")}
      columns={columns}
      rowKey={(row) => row.recordNo}
      rowHref={(row) => sprPath(row.recordNo)}
      query={query}
      onQueryChange={setQuery}
      list={list}
      hasSamples
      searchPlaceholder={t("searchPlaceholder")}
      filters={filters}
      actions={ACTIONS}
      loadPage={(page) => sprsList({ ...params, page, pageSize: 200 })}
      empty={{ title: t("empty.title"), description: t("empty.description") }}
    />
  );
}
