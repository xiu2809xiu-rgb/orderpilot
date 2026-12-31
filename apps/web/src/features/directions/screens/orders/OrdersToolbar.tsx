import { FolderArchive } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MoreTools } from "@/components/list-page/MoreTools";
import { LateAuditPackDialog } from "@/features/audit-packs/LateAuditPackDialog";
import { useMayBuildPack } from "@/features/audit-packs/useMayBuildPack";
import { FiltersPanel } from "./filters/FiltersPanel";
import { OrdersSearch } from "./filters/OrdersSearch";
import type { OrderRow } from "./orderRow";
import type { OrdersWorkspace } from "./useOrdersWorkspace";

/**
 * What a person does with the list as a whole, beside its views: search it,
 * filter and lay it out behind one Filters button, and take the rows away as a
 * file or on paper from the More menu. Export and Print normally take every
 * row the filters show. Once a row is ticked, the floating bulk-action bar
 * (BulkActionBar.tsx) takes over Export, Print and Clear for the ticked ones,
 * so More is hidden here rather than say the same thing twice. More also has
 * the audit pack, which asks for itself whose papers it is to hold.
 */
export function OrdersToolbar({
  w,
  rows,
  appliedWords,
  warningId,
}: {
  w: OrdersWorkspace;
  /** The rows to take away: every row in the view while none is ticked. */
  rows: readonly OrderRow[];
  /** What narrowed the list, in words, for the head of a printout. */
  appliedWords: readonly string[];
  /** The id of what is wrong with the filters, in words, when something is. */
  warningId?: string | undefined;
}) {
  const { t } = useTranslation("directions-orders");
  const { t: tc } = useTranslation("components");
  const mayPack = useMayBuildPack();
  const [packing, setPacking] = useState(false);
  // Until the orders have arrived there is nothing to take away.
  const blockedReason =
    w.status === "loading"
      ? tc("table.stillLoading")
      : w.status === "ready"
        ? undefined
        : tc("states.errorTitle");
  return (
    <div className="od-toolbar">
      <OrdersSearch value={w.query.search} onChange={w.change} />
      <FiltersPanel w={w} warningId={warningId} />
      {/* Hidden, not removed, while rows are ticked: a print that is running
          would be cancelled by unmounting the component that owns it. */}
      <MoreTools
        columns={w.table.shown}
        rows={rows}
        exportOptions={{
          fileName: "orders",
          // All of them, not only the page on screen, and they are here already.
          loadRows: () => Promise.resolve(rows),
        }}
        print={{
          label: t("toolbar.print"),
          title: t("title"),
          filters: appliedWords,
        }}
        extra={
          mayPack
            ? {
                label: tc("auditPack"),
                icon: FolderArchive,
                onRun: () => {
                  setPacking(true);
                },
              }
            : undefined
        }
        blocked={blockedReason}
        hidden={w.selection.selected.length > 0}
      />
      <LateAuditPackDialog
        open={packing}
        onClose={() => {
          setPacking(false);
        }}
      />
    </div>
  );
}
