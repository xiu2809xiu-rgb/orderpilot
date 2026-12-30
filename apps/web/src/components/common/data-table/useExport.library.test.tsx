import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useToastStore } from "../toast";
import { useExport } from "./useExport";

// Excel's library is asked for when an export begins. Here it never comes, as on
// a line that broke. A file of its own, because a module is loaded once.
vi.mock("./export/excel", () => {
  throw new Error("the library did not come");
});
const downloadFile = vi.hoisted(() => vi.fn());
vi.mock("./export/download", () => ({
  CSV_MIME: "text/csv",
  XLSX_MIME: "xlsx",
  downloadFile,
}));

// Rows that fail are over before the library is, and then nobody waits for it:
// left alone, its failure would be an error of the page.
it.each([
  ["comes after the rows", () => Promise.resolve([])],
  ["is of no use any more", () => Promise.reject(new Error("down"))],
])("says once that the export failed when the library %s", async (_, rows) => {
  const { result } = renderHook(() =>
    useExport([], [], { fileName: "customers", loadRows: rows }),
  );
  await act(async () => {
    await result.current.run("xlsx");
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  expect(
    useToastStore.getState().items.map(({ kind, message }) => [kind, message]),
  ).toEqual([["error", "The export failed. Try again."]]);
  expect(downloadFile).not.toHaveBeenCalled();
  expect(result.current.running).toBe(false);
});
