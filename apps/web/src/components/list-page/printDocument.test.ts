import { afterEach, describe, expect, it, vi } from "vitest";
import type { DataTableColumn } from "@/components/common";
import {
  onePage,
  printer,
  printRows,
  type PrintJob,
  type PrintWords,
} from "./printDocument";

interface Row {
  no: string;
}
const words: PrintWords = {
  title: "Items",
  filters: "Filters: none",
  printedOn: "Printed 29 Dec 2026, 10:04 am",
  demo: "Synthetic demo data",
  pageOf: "Page {{page}} of {{pages}}",
  rows: (count) => `${String(count)} rows`,
};
const columns: readonly DataTableColumn<Row>[] = [
  { id: "no", header: "No.", cell: (row) => row.no, exportValue: (r) => r.no },
];
const job = (more: Partial<PrintJob<Row>>): PrintJob<Row> => ({
  words,
  columns,
  pages: onePage([{ no: "I-0001" }, { no: "I-0002" }]),
  ...more,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a printed list, just before its dialog opens", () => {
  it("has every row in, says so, and gives the page a moment to draw that", async () => {
    const seen: string[] = [];
    const rowsNow = () => {
      const frame = document.querySelector("iframe");
      const rows = frame?.contentDocument?.querySelectorAll("tbody tr");
      return String(rows?.length);
    };
    vi.spyOn(printer, "print").mockImplementation((frame) => {
      seen.push("dialog");
      frame.dispatchEvent(new Event("afterprint"));
    });
    await printRows(
      job({
        onProgress: (done, total) => {
          seen.push(`${String(done)} of ${String(total)}`);
        },
        onReady: () => {
          seen.push(`ready with ${rowsNow()}`);
          // The page would draw here. The dialog must not have opened yet.
          setTimeout(() => {
            seen.push("drawn");
          }, 20);
        },
      }),
    );
    expect(seen).toEqual(["2 of 2", "ready with 2", "drawn", "dialog"]);
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("opens none when the print is given up in that moment", async () => {
    const dialog = vi.spyOn(printer, "print");
    const stop = new AbortController();
    const ended = printRows(
      job({
        signal: stop.signal,
        onReady: () => {
          stop.abort();
        },
      }),
    );
    await expect(ended).rejects.toThrow();
    expect(dialog).not.toHaveBeenCalled();
    expect(document.querySelector("iframe")).toBeNull();
  });
});
