import { MoreMenu } from "./MoreMenu";
import type { ExportOptions } from "./ExportMenu";
import type { DataTableColumn } from "./types";
import { useExport } from "./useExport";

/** More with Export only, for the tables that have no print view. */
export function MoreExport<Row>({
  columns,
  rows,
  options,
}: {
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  options: ExportOptions<Row>;
}) {
  const exporter = useExport(columns, rows, options);
  return <MoreMenu exporter={exporter} pageOnly={!options.loadRows} />;
}
