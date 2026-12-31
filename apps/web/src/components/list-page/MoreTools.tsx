import type { DataTableColumn } from "@/components/common";
import type { ExportOptions } from "@/components/common/data-table/ExportMenu";
import {
  MoreMenu,
  type MoreExtra,
} from "@/components/common/data-table/MoreMenu";
import { useExport } from "@/components/common/data-table/useExport";
import type { RowPage } from "@/components/common/data-table/useUrlQuery";
import { usePrint } from "./usePrint";

interface MoreToolsProps<Row> {
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  /** Absent when the list has no export. */
  exportOptions?: ExportOptions<Row> | undefined;
  /** Absent when the list has no print. */
  print?:
    | {
        label: string;
        title: string;
        filters: readonly string[];
        pages?: (() => AsyncIterable<RowPage<Row>>) | undefined;
      }
    | undefined;
  /** What else the page can do with the list. */
  extra?: MoreExtra | undefined;
  /** Why the rows cannot be taken away yet. */
  blocked?: string | undefined;
  /** Drawn but hidden, so a print that is running is not cancelled. */
  hidden?: boolean;
}

/** The More menu with Export and Print, whose hooks live in this one component. */
export function MoreTools<Row>({
  columns,
  rows,
  exportOptions,
  print,
  extra,
  blocked,
  hidden = false,
}: MoreToolsProps<Row>) {
  const exporter = useExport(columns, rows, exportOptions ?? { fileName: "" });
  const printer = usePrint({
    title: print?.title ?? "",
    filters: print?.filters ?? [],
    columns,
    rows,
    pages: print?.pages,
  });
  return (
    <MoreMenu
      exporter={exportOptions ? exporter : undefined}
      pageOnly={exportOptions ? !exportOptions.loadRows : false}
      print={print ? { ...printer, label: print.label } : undefined}
      extra={extra}
      blocked={blocked}
      hidden={hidden}
    />
  );
}
