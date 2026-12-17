import { Printer } from "lucide-react";
import type { DataTableColumn } from "@/components/common";
import type { RowPage } from "@/components/common/data-table/useUrlQuery";
import { Button } from "@/components/ui/button";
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
  const { start, running, preparing } = usePrint({
    title,
    filters,
    columns,
    rows,
    pages,
  });
  return (
    <>
      <Button
        variant="outline"
        aria-disabled={running ? true : undefined}
        onClick={() => {
          if (!running) void start();
        }}
      >
        <Printer aria-hidden="true" />
        {running ? preparing : label}
      </Button>
      <span role="status" className="sr-only">
        {preparing}
      </span>
    </>
  );
}
