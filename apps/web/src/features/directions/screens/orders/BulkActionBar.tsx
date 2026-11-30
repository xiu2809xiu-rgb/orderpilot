import { Download, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { DataTableColumn } from "@/components/common";
import {
  CSV_MIME,
  downloadFile,
} from "@/components/common/data-table/export/download";
import { toCsv } from "@/components/common/data-table/export/csv";
import { Button } from "@/components/ui/button";
import type { OrderRow } from "./orderRow";

// A byte order mark makes Excel read the CSV as UTF-8 (as ExportMenu does).
const BOM = String.fromCodePoint(0xfeff);

/**
 * The bar across the top of the workspace while one or more rows are
 * ticked: how many, and the two things a person does with them next, Export
 * CSV and Clear. It is not the standing toolbar below, which stays whether
 * or not a row is ticked and offers more (Saved views, Columns, Print): this
 * is the short-cut a ticked row earns, gone the moment nothing is ticked.
 */
export function BulkActionBar({
  count,
  rows,
  columns,
  onClear,
}: {
  /** How many rows are ticked. */
  count: number;
  /** The ticked rows, to export. */
  rows: readonly OrderRow[];
  columns: readonly DataTableColumn<OrderRow>[];
  onClear: () => void;
}) {
  const { t } = useTranslation("directions-orders");
  if (count === 0) return null;
  return (
    <div className="od-bulk" role="status">
      <span className="numeral od-bulk-count">
        {t("bulk.selected", { count })}
      </span>
      <span aria-hidden="true" className="od-bulk-sep">
        &middot;
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => {
          downloadFile("orders.csv", `${BOM}${toCsv(columns, rows)}`, CSV_MIME);
        }}
      >
        <Download aria-hidden="true" />
        {t("bulk.exportCsv")}
      </Button>
      <span aria-hidden="true" className="od-bulk-sep">
        &middot;
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={onClear}>
        <X aria-hidden="true" />
        {t("bulk.clear")}
      </Button>
    </div>
  );
}
