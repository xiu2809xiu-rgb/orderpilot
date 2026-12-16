import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DataTableColumn } from "./types";
import { useExport } from "./useExport";

export interface ExportOptions<Row> {
  /** Without extension, for example "orders". */
  fileName: string;
  /**
   * Fetches every row that matches the current view. Without it, an export
   * holds the rows on screen, and the menu says so.
   */
  loadRows?: () => Promise<readonly Row[]>;
}

interface ExportMenuProps<Row> extends ExportOptions<Row> {
  columns: readonly DataTableColumn<Row>[];
  /** The rows on this page. */
  rows: readonly Row[];
}

/** CSV and Excel export of the shown columns. Excel's library loads on first use. */
export function ExportMenu<Row>({
  columns,
  rows,
  fileName,
  loadRows,
}: ExportMenuProps<Row>) {
  const { t } = useTranslation("components");
  const { run, message, failed } = useExport(columns, rows, {
    fileName,
    loadRows,
  });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <Download aria-hidden="true" />
            {t("table.export")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {loadRows ? null : (
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
              {t("table.exportPageNote")}
            </DropdownMenuLabel>
          )}
          <DropdownMenuItem
            onSelect={() => {
              void run("csv");
            }}
          >
            {t("table.exportCsv")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              void run("xlsx");
            }}
          >
            {t("table.exportExcel")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span
        role="status"
        className={failed ? "text-sm text-destructive" : "sr-only"}
      >
        {message}
      </span>
    </>
  );
}
