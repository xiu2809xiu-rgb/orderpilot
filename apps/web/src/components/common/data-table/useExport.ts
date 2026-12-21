import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toCsv } from "./export/csv";
import { CSV_MIME, XLSX_MIME, downloadFile } from "./export/download";
import type { ExportOptions } from "./ExportMenu";
import type { DataTableColumn } from "./types";

// A byte order mark makes Excel read the CSV as UTF-8.
const BOM = String.fromCodePoint(0xfeff);

export interface ExportRun {
  run: (format: "csv" | "xlsx") => Promise<void>;
  /** What the person is told: working, done or failed. Empty before the first run. */
  message: string;
  failed: boolean;
}

/**
 * CSV and Excel export of the shown columns. Excel's library loads on first
 * use. The hook belongs in a component that stays mounted: the menu that
 * starts an export unmounts its items when it closes.
 */
export function useExport<Row>(
  columns: readonly DataTableColumn<Row>[],
  rows: readonly Row[],
  { fileName, loadRows }: ExportOptions<Row>,
): ExportRun {
  const { t } = useTranslation("components");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);

  async function run(format: "csv" | "xlsx") {
    setFailed(false);
    setMessage(t("table.exporting"));
    try {
      const data = loadRows ? await loadRows() : rows;
      if (format === "csv") {
        downloadFile(
          `${fileName}.csv`,
          `${BOM}${toCsv(columns, data)}`,
          CSV_MIME,
        );
      } else {
        const { toXlsx } = await import("./export/excel");
        downloadFile(
          `${fileName}.xlsx`,
          await toXlsx(columns, data, fileName),
          XLSX_MIME,
        );
      }
      setMessage(t("table.exportDone"));
    } catch {
      setFailed(true);
      setMessage(t("table.exportFailed"));
    }
  }

  return { run, message, failed };
}
