import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { DataTableColumn } from "@/components/common";
import { ExportMenu } from "@/components/common/data-table/ExportMenu";
import { Button } from "@/components/ui/button";
import { PrintButton } from "@/components/list-page/PrintButton";
import type { OrderRow } from "./orderRow";

// Decorative only (the span around it is aria-hidden), so it is a character,
// not a word a screen reader says or a translator ever touches: written as
// an expression, not JSX text, so it reads as data to the no-hard-coded-text
// check, the way an icon does.
const MIDDLE_DOT = "\u00b7";

/**
 * Floats over the bottom centre of the screen while one or more rows are
 * ticked: how many, and the things a person does with them next, Export
 * (CSV or Excel), Print and Clear. It stays in view at any scroll position,
 * the way a toast does, rather than sit in the page's own flow where
 * scrolling could carry it out of sight. Centred, not right-anchored like
 * the Toaster, and lifted clear of a toast's own band below 1200 px
 * (orders.css's own comment on `.od-bulk-float` says why). It is not the
 * standing toolbar above the table, which stays whether or not a row is
 * ticked and offers more (Saved views, Columns): this is the short-cut a
 * ticked row earns, gone the moment nothing is ticked.
 */
export function BulkActionBar({
  count,
  rows,
  columns,
  title,
  filters,
  onClear,
}: {
  /** How many rows are ticked. */
  count: number;
  /** The ticked rows, to export or print. */
  rows: readonly OrderRow[];
  columns: readonly DataTableColumn<OrderRow>[];
  /** The page's own title, for Print's header. */
  title: string;
  /** The filters in force, in words, for Print's own line. */
  filters: readonly string[];
  onClear: () => void;
}) {
  const { t } = useTranslation("directions-orders");
  if (count === 0) return null;
  return (
    <div className="od-bulk-float">
      <div className="od-bulk" role="group" aria-label={t("bulk.label")}>
        <span className="numeral od-bulk-count" role="status">
          {t("bulk.selected", { count })}
        </span>
        <span aria-hidden="true" className="od-bulk-sep">
          {MIDDLE_DOT}
        </span>
        <ExportMenu
          columns={columns}
          rows={rows}
          fileName="orders"
          loadRows={() => Promise.resolve(rows)}
        />
        <span aria-hidden="true" className="od-bulk-sep">
          {MIDDLE_DOT}
        </span>
        <PrintButton
          label={t("toolbar.print")}
          title={title}
          filters={filters}
          columns={columns}
          rows={rows}
        />
        <span aria-hidden="true" className="od-bulk-sep">
          {MIDDLE_DOT}
        </span>
        <Button type="button" variant="ghost" onClick={onClear}>
          <X aria-hidden="true" />
          {t("bulk.clear")}
        </Button>
      </div>
    </div>
  );
}
