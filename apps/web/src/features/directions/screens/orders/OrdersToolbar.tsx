import type { DataTableColumn, TableStatus } from "@/components/common";
import { ColumnSettings } from "@/components/common/data-table/ColumnSettings";
import { SavedViews } from "@/components/common/data-table/SavedViews";
import type { TablePrefs } from "@/components/common/data-table/useTablePrefs";
import { MoreTools } from "@/components/list-page/MoreTools";
import { useTranslation } from "react-i18next";
import { fromSavedView, toSavedQuery } from "./savedViews";
import { SortMenu } from "./SortMenu";
import type { OrderRow } from "./orderRow";
import type { Sort, SortId, OrdersQuery } from "./ordersQuery";

/**
 * What a person does with the list as a whole: save the filters as a view,
 * choose the columns and the sort, and take the rows away as a file or on
 * paper from the More menu. Export and Print normally take every row the
 * filters show. Once a row is ticked, the floating bulk-action bar
 * (BulkActionBar.tsx) takes over Export, Print and Clear for the ticked ones,
 * so More is hidden here rather than say the same thing twice.
 */
export function OrdersToolbar({
  query,
  columns,
  shown,
  visibleIds,
  prefs,
  rows,
  appliedWords,
  ticked,
  status,
  sort,
  onSort,
  valueHidden,
  onApply,
}: {
  query: OrdersQuery;
  columns: readonly DataTableColumn<OrderRow>[];
  shown: readonly DataTableColumn<OrderRow>[];
  visibleIds: ReadonlySet<string>;
  prefs: TablePrefs;
  /** The rows to take away: every row in the view (nothing is ticked here). */
  rows: readonly OrderRow[];
  appliedWords: readonly string[];
  /** How many rows are ticked, so this bar can step aside for the floating one. */
  ticked: number;
  /** Until the orders have arrived there is nothing to take away. */
  status: TableStatus;
  sort: Sort | null;
  onSort: (id: SortId) => void;
  /** The role may not see amounts, so the Sort menu leaves Value off too. */
  valueHidden: boolean;
  onApply: (query: OrdersQuery) => void;
}) {
  const { t } = useTranslation("directions-orders");
  const { t: tc } = useTranslation("components");
  const blockedReason =
    status === "loading"
      ? tc("table.stillLoading")
      : status === "ready"
        ? undefined
        : tc("states.errorTitle");
  return (
    <div className="od-toolbar">
      <SavedViews
        saved={prefs.saved}
        onApply={(view) => {
          onApply(fromSavedView(view));
          prefs.applyColumns(view);
        }}
        onSave={(name) => {
          prefs.saveView(name, toSavedQuery(query));
        }}
        onDelete={prefs.deleteView}
      />
      <ColumnSettings
        columns={columns}
        visible={visibleIds}
        onVisibleChange={(ids) => {
          prefs.setHidden(
            columns.filter((c) => !ids.includes(c.id)).map((c) => c.id),
          );
        }}
        onOrderChange={prefs.setOrder}
        onReset={prefs.resetColumns}
      />
      <SortMenu sort={sort} onSort={onSort} valueHidden={valueHidden} />
      {/* Hidden, not removed, while rows are ticked: a print that is running
          would be cancelled by unmounting the component that owns it. */}
      <MoreTools
        columns={shown}
        rows={rows}
        exportOptions={{ fileName: "orders" }}
        print={{
          label: t("toolbar.print"),
          title: t("title"),
          filters: appliedWords,
        }}
        blocked={blockedReason}
        hidden={ticked > 0}
      />
    </div>
  );
}
