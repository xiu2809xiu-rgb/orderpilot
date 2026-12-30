import { Printer } from "lucide-react";
import type { DataTableColumn } from "@/components/common";
import type { RowPage } from "@/components/common/data-table/useUrlQuery";
import { ProgressButton } from "@/components/common/ProgressButton";
import { usePrint } from "./usePrint";

interface PrintButtonProps<Row> {
  label: string;
  title: string;
  filters: readonly string[];
  columns: readonly DataTableColumn<Row>[];
  /** The rows on screen. */
  rows: readonly Row[];
  /** Every row the filter shows, a page at a time. Without it the print holds the rows on screen. */
  pages?: (() => AsyncIterable<RowPage<Row>>) | undefined;
}

/** The Print button of the floating bulk bar: the print itself is `usePrint`. */
export function PrintButton<Row>({
  label,
  title,
  filters,
  columns,
  rows,
  pages,
}: PrintButtonProps<Row>) {
  const { start, running } = usePrint({ title, filters, columns, rows, pages });
  return (
    <ProgressButton
      variant="outline"
      progress={running ? "working" : "idle"}
      onClick={() => void start()}
    >
      <Printer aria-hidden="true" />
      {label}
    </ProgressButton>
  );
}
