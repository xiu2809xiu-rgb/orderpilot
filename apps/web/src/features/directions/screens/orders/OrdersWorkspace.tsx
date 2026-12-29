import { TriangleAlert } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { DemoBadge } from "@/components/common/DemoBadge";
import { Pagination } from "@/components/common/data-table/Pagination";
import { useFirstWait } from "@/lib/useFirstWait";
import { SALES_STEP_IDS } from "../../data/estimates";
import { Alert, AlertDescription, AlertTitle } from "@/components/kit/Alert";
import { AppliedFilters } from "./AppliedFilters";
import { BoardState } from "./BoardState";
import { BulkActionBar } from "./BulkActionBar";
import { OrderOperationLog } from "./OrderOperationLog";
import { OrdersBoard } from "./OrdersBoard";
import { OrdersTable } from "./OrdersTable";
import { OrdersToolbar } from "./OrdersToolbar";
import { OrdersViews } from "./OrdersViews";
import { NO_FILTERS, PAGE_SIZES, rangeReversed } from "./ordersQuery";
import { LOADED } from "./useOrderRows";
import type { OrdersWorkspace as Workspace } from "./useOrdersWorkspace";

/**
 * The workspace under the title: the views, the search and one Filters button
 * in a row, what is in force, the notices, and then the table or the board. It
 * draws what the hook worked out and decides nothing of its own.
 */
export function OrdersWorkspace({
  w,
  onPeek,
}: {
  w: Workspace;
  onPeek: (orderNo: string) => void;
}) {
  const { t } = useTranslation("directions-orders");
  const { query, change, data, status } = w;
  const { view } = query;
  const waiting = useFirstWait(status === "loading");
  // The log of one order is shown when exactly one row is ticked.
  const only =
    w.selection.selected.length === 1 ? w.selection.selected[0] : undefined;
  const takeaway = w.selection.selected.length
    ? w.selection.selected
    : w.filtered;
  const appliedWords = [
    ...(view === "all" ? [] : [t(`views.${view}`)]),
    ...w.chips.map((chip) => chip.label),
  ];
  const ticked = w.selection.selected.length;
  // A reversed range is ignored, yet the address still holds both dates: with
  // the panel closed nothing else would say why the list is not narrowed.
  const warningId = useId();
  const reversed = rangeReversed(query);
  return (
    <div className="od-work" data-ticked={ticked > 0 || undefined}>
      <div className="od-top">
        <OrdersViews
          view={view}
          counts={status === "ready" ? w.counts : null}
          waiting={status === "loading"}
          showMine={w.showMine}
          onChange={(next) => {
            change({ view: next });
            // Nothing can be ticked or seen on the board, so a tick kept from
            // the list would leave the floating bar up over an empty view.
            if (next === "stage") w.selection.clear();
          }}
        />
        <OrdersToolbar
          w={w}
          rows={takeaway}
          appliedWords={appliedWords}
          warningId={reversed ? warningId : undefined}
        />
      </div>
      {reversed ? (
        <p
          id={warningId}
          className="od-range-error fs-14 flex items-center gap-1.5"
        >
          <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
          {t("filters.datesNotInOrder")}
        </p>
      ) : null}
      <AppliedFilters
        chips={w.sortChip ? [...w.chips, w.sortChip] : w.chips}
        onChange={change}
      />
      {/* One outage, one message: when the list itself failed, its error says so. */}
      {status === "ready" && data.trackerMissing ? (
        <Alert variant="warning">
          <AlertTitle>{t("notices.trackerTitle")}</AlertTitle>
          <AlertDescription>{t("notices.trackerBody")}</AlertDescription>
        </Alert>
      ) : null}
      {data.truncated ? (
        <Alert variant="info">
          <AlertTitle>
            {t("notices.truncated", { shown: LOADED, total: data.total })}
          </AlertTitle>
        </Alert>
      ) : null}
      <p role="status" className="sr-only">
        {status === "ready"
          ? t("table.showing", { count: w.filtered.length })
          : ""}
      </p>
      {view === "stage" && status !== "ready" ? (
        <BoardState status={status} error={data.error} onRetry={data.refetch} />
      ) : view === "stage" ? (
        <OrdersBoard
          rows={w.filtered}
          onPeek={onPeek}
          onOpenStep={(position) => {
            change({ view: "all", step: SALES_STEP_IDS[position - 1] ?? null });
          }}
        />
      ) : (
        <>
          <OrdersTable
            columns={w.fitted}
            fit={w.fit}
            rows={w.pageRows}
            status={status}
            error={data.error}
            filtered={
              w.chips.length > 0 || query.search !== "" || view !== "all"
            }
            sort={w.sort}
            selection={w.selection.table}
            onSort={w.onSort}
            onPeek={onPeek}
            onRetry={data.refetch}
            onClearFilters={() => {
              change({ ...NO_FILTERS, search: "", view: "all" });
            }}
          />
          {only ? <OrderOperationLog orderNo={only.orderNo} /> : null}
          {/* Every figure here is made up, and the label stays where the count is. */}
          <div className="od-foot">
            <span className="dx-late" data-held={waiting ? "" : undefined}>
              <DemoBadge kind="synthetic" />
            </span>
            <Pagination
              page={w.page}
              pageSize={query.pageSize}
              total={status === "ready" ? w.filtered.length : 0}
              quiet={status !== "ready"}
              held={waiting}
              pageSizes={PAGE_SIZES}
              onPage={(page) => {
                change({ page });
              }}
              onPageSize={(pageSize) => {
                change({ pageSize });
              }}
            />
          </div>
        </>
      )}
      {/* Last in the DOM, not first: it is fixed in place over the bottom
          centre regardless, but a tab walk now reaches it after the table
          and the pagination rather than straight after the title. */}
      <BulkActionBar
        count={ticked}
        rows={w.selection.selected}
        columns={w.table.shown}
        title={t("title")}
        filters={appliedWords}
        onClear={w.selection.clear}
      />
    </div>
  );
}
