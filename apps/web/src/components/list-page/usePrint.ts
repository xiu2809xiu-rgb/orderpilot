import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DataTableColumn } from "@/components/common";
import type { RowPage } from "@/components/common/data-table/useUrlQuery";
import { startWork } from "@/components/common/longWork";
import { toast } from "@/components/common/toast";
import { onePage, printRows, type PrintWords } from "./printDocument";

const WHEN = new Intl.DateTimeFormat("en-SG", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Singapore",
});

export interface PrintSource<Row> {
  title: string;
  filters: readonly string[];
  columns: readonly DataTableColumn<Row>[];
  /** The rows on screen. */
  rows: readonly Row[];
  /** Every row the filter shows, a page at a time. Without it the print holds the rows on screen. */
  pages?: (() => AsyncIterable<RowPage<Row>>) | undefined;
}

export interface PrintRun {
  start: () => Promise<void>;
  /** True until the print dialog has closed. Another print does nothing until then. */
  running: boolean;
}

/**
 * Print: streams every row the filter shows into a print document of its own,
 * showing in the corner how far it has got, then opens the browser's print
 * dialog. Leaving the component that holds the hook cancels a running print:
 * its dialog would come up over another page. So that component must stay
 * mounted while a menu opens and closes.
 */
export function usePrint<Row>({
  title,
  filters,
  columns,
  rows,
  pages,
}: PrintSource<Row>): PrintRun {
  const { t } = useTranslation("list-page");
  const { t: tc } = useTranslation("components");
  const [running, setRunning] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      current.current?.abort();
    },
    [],
  );

  async function start() {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setRunning(true);
    const work = startWork(t("print.preparing"));
    controller.signal.addEventListener("abort", work.end);
    const words: PrintWords = {
      title,
      filters:
        filters.length > 0
          ? t("print.filters", { filters: filters.join("; ") })
          : t("print.noFilters"),
      printedOn: t("print.printedOn", { when: WHEN.format(new Date()) }),
      demo: tc("badges.synthetic"),
      pageOf: t("print.pageOf", { page: "{{page}}", pages: "{{pages}}" }),
      rows: (count) => t("print.rows", { count }),
    };
    try {
      await printRows({
        words,
        columns: columns.filter((column) => column.exportValue),
        pages: pages ? pages() : onePage(rows),
        signal: controller.signal,
        onProgress: work.tell,
        onReady: work.end,
      });
    } catch {
      if (!controller.signal.aborted) toast.failed(t("print.failed"));
    } finally {
      work.end();
      setRunning(false);
      current.current = null;
    }
  }

  return { start, running };
}
