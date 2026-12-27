import { useTranslation } from "react-i18next";
import { ColumnChoices } from "@/components/common/data-table/ColumnChoices";
import { SavedViewList } from "@/components/common/data-table/SavedViewList";
import { Fold } from "@/components/parts/Fold";
import type { OrdersQuery } from "../ordersQuery";
import { fromSavedView, toSavedQuery } from "../savedViews";
import type { OrdersWorkspace } from "../useOrdersWorkspace";

/**
 * How the list is laid out, folded away under the sort: the columns with their
 * order, and the views a person has saved under a name. Applying a view sets
 * the filters above it too, so the panel stays open and shows them.
 */
export function ViewFolds({
  query,
  table,
  onApply,
}: {
  query: OrdersQuery;
  table: OrdersWorkspace["table"];
  onApply: (query: OrdersQuery) => void;
}) {
  const { t } = useTranslation("components");
  const { arranged, visibleIds, prefs } = table;
  return (
    <div>
      <Fold summary={t("table.columns")}>
        <div className="space-y-2 pt-2 pb-4">
          <ColumnChoices
            titleHidden
            columns={arranged}
            visible={visibleIds}
            onVisibleChange={(ids) => {
              prefs.setHidden(
                arranged.filter((c) => !ids.includes(c.id)).map((c) => c.id),
              );
            }}
            onOrderChange={prefs.setOrder}
            onReset={prefs.resetColumns}
          />
        </div>
      </Fold>
      <Fold summary={t("table.saved")} className="mt-2">
        <div className="pt-2">
          <SavedViewList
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
        </div>
      </Fold>
    </div>
  );
}
