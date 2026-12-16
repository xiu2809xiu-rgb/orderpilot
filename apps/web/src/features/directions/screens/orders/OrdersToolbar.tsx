import type { DataTableColumn } from "@/components/common";
import { ColumnSettings } from "@/components/common/data-table/ColumnSettings";
import { ExportMenu } from "@/components/common/data-table/ExportMenu";
import { SavedViews } from "@/components/common/data-table/SavedViews";
import type { TablePrefs } from "@/components/common/data-table/useTablePrefs";
import { PrintButton } from "@/components/list-page/PrintButton";
import { useTranslation } from "react-i18next";
import { fromSavedView, toSavedQuery } from "./savedViews";
import { SortMenu } from "./SortMenu";
import type { OrderRow } from "./orderRow";
import type { Sort, SortId, OrdersQuery } from "./ordersQuery";

/**
 * What a person does with the list as a whole: save the filters as a view,
 * choose the columns, and take the rows away as a file or on paper. Export
 * and Print normally take every row the filters show. Once a row is ticked,
 * the floating bulk-action bar (BulkActionBar.tsx) takes over Export, Print
 * and Clear for the ticked ones instead, so this bar drops its own copies
 * rather than say the same count, Export and Print twice.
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
  ready,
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
  /** The orders have arrived: until then there is nothing to take away. */
  ready: boolean;
  sort: Sort | null;
  onSort: (id: SortId) => void;
  /** The role may not see amounts, so the Sort menu leaves Value off too. */
  valueHidden: boolean;
  onApply: (query: OrdersQuery) => void;
}) {
  const { t } = useTranslation("directions-orders");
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
      {ticked === 0 ? (
        // A disabled fieldset disables both buttons, so a click before the
        // orders arrive cannot export or print an empty list.
        <fieldset className="od-takeaway" disabled={!ready}>
          <ExportMenu columns={shown} rows={rows} fileName="orders" />
          <PrintButton
            label={t("toolbar.print")}
            title={t("title")}
            filters={appliedWords}
            columns={shown}
            rows={rows}
          />
        </fieldset>
      ) : null}
    </div>
  );
}
