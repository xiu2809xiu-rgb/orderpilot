import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DataTableColumn } from "@/components/common";
import type { RowPage } from "@/components/common/data-table/useUrlQuery";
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
  /** True while rows are being gathered. */
  running: boolean;
  /** How far it has got, in words; empty when no print is running. */
  preparing: string;
}

/**
 * Print: streams every row the filter shows into a print document of its own,
 * saying how far it has got, then opens the browser's print dialog. Leaving
 * the component that holds the hook cancels a running print, so that
 * component must stay mounted while a menu opens and closes.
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
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const running = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      running.current?.abort();
    },
    [],
  );

  async function start() {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setProgress({ done: 0, total: 0 });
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
        onProgress: (done, total) => {
          setProgress({ done, total });
        },
      });
    } catch {
      if (!controller.signal.aborted) toast.failed(t("print.failed"));
    } finally {
      if (!controller.signal.aborted) setProgress(undefined);
      running.current = null;
    }
  }

  const preparing = progress
    ? progress.total > 0
      ? t("print.preparingCount", progress)
      : t("print.preparing")
    : "";
  return { start, running: progress !== undefined, preparing };
}
