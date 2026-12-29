import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { startWork } from "../longWork";
import { toast } from "../toast";
import { toCsv } from "./export/csv";
import { CSV_MIME, XLSX_MIME, downloadFile } from "./export/download";
import type { ExportOptions } from "./ExportMenu";
import type { DataTableColumn } from "./types";

// A byte order mark makes Excel read the CSV as UTF-8.
const BOM = String.fromCodePoint(0xfeff);
const MIME = { csv: CSV_MIME, xlsx: XLSX_MIME };

export type ExportFormat = keyof typeof MIME;

export interface ExportRun {
  run: (format: ExportFormat) => Promise<void>;
  /** True until the file is there or has failed. Another run does nothing until then. */
  running: boolean;
}

/**
 * CSV and Excel export of the shown columns. The corner shows how far it is and
 * says how it ended, so it goes on when the person leaves the list meanwhile.
 * It ends without a word when they sign out: whoever signs in after them did not
 * ask for the file, and may not see all of it.
 */
export function useExport<Row>(
  columns: readonly DataTableColumn<Row>[],
  rows: readonly Row[],
  { fileName, loadRows }: ExportOptions<Row>,
): ExportRun {
  const { t } = useTranslation("components");
  const [running, setRunning] = useState(false);
  const busy = useRef(false);

  async function run(format: ExportFormat) {
    if (busy.current) return;
    busy.current = true;
    setRunning(true);
    // The rows are one step. Excel has a second: its library, and the file.
    const work = startWork(t("table.exporting"), format === "xlsx" ? 2 : 1);
    try {
      // The library is large: asked for now, it comes while the rows do.
      const excel = format === "xlsx" ? import("./export/excel") : null;
      // Should the rows fail first, nobody waits for it any more.
      excel?.catch(() => undefined);
      const data = loadRows
        ? await loadRows((done, total) => {
            // Stops here, before the next page is asked for in somebody else's name.
            if (work.isOver()) throw new Error("The person who asked has gone");
            work.tell(done, total);
          })
        : rows;
      work.next();
      const file = excel
        ? await (await excel).toXlsx(columns, data, fileName)
        : `${BOM}${toCsv(columns, data)}`;
      if (work.isOver()) return;
      downloadFile(`${fileName}.${format}`, file, MIME[format]);
      toast.done(t("table.exportDone"));
    } catch {
      if (!work.isOver()) toast.failed(t("table.exportFailed"));
    } finally {
      work.end();
      busy.current = false;
      setRunning(false);
    }
  }

  return { run, running };
}
