import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSessionStore } from "@/stores/session";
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

const viewerNow = () => useSessionStore.getState().session?.user.id;

/**
 * CSV and Excel export of the shown columns. The corner shows how far it is and
 * says how it ended, so it goes on when the person leaves the list meanwhile.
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
    const viewer = viewerNow();
    // The rows are one step. Excel has a second: its library, and the file.
    const work = startWork(t("table.exporting"), format === "xlsx" ? 2 : 1);
    try {
      // The library is large: asked for now, it comes while the rows do.
      const excel = format === "xlsx" ? import("./export/excel") : null;
      // Should the rows fail first, nobody waits for it any more.
      excel?.catch(() => undefined);
      const data = loadRows ? await loadRows(work.tell) : rows;
      work.next();
      const file = excel
        ? await (await excel).toXlsx(columns, data, fileName)
        : `${BOM}${toCsv(columns, data)}`;
      // Whoever has signed in since did not ask for it, and may not see it all.
      if (viewerNow() !== viewer) return;
      downloadFile(`${fileName}.${format}`, file, MIME[format]);
      toast.done(t("table.exportDone"));
    } catch {
      if (viewerNow() === viewer) toast.failed(t("table.exportFailed"));
    } finally {
      work.end();
      busy.current = false;
      setRunning(false);
    }
  }

  return { run, running };
}
