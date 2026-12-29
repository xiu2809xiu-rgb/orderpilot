import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MenuAction } from "./MenuAction";
import type { DataTableColumn } from "./types";
import { useExport } from "./useExport";

export interface ExportOptions<Row> {
  /** Without extension, for example "orders". */
  fileName: string;
  /**
   * Fetches every row that matches the current view, and tells how many are in.
   * Without it, an export holds the rows on screen, and the menu says so.
   */
  loadRows?: (
    tell?: (done: number, total: number) => void,
  ) => Promise<readonly Row[]>;
}

/** CSV and Excel export of exactly these rows. Excel's library loads on first use. */
export function ExportMenu<Row>({
  columns,
  rows,
  fileName,
}: {
  columns: readonly DataTableColumn<Row>[];
  rows: readonly Row[];
  fileName: string;
}) {
  const { t } = useTranslation("components");
  const { run, running } = useExport(columns, rows, { fileName });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <Download aria-hidden="true" />
          {t("table.export")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <MenuAction off={running} onRun={() => void run("csv")}>
          {t("table.exportCsv")}
        </MenuAction>
        <MenuAction off={running} onRun={() => void run("xlsx")}>
          {t("table.exportExcel")}
        </MenuAction>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
