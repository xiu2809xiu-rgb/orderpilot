import { describe, expect, it, vi } from "vitest";
import { exportsOf } from "./listExports";

const PAGES = [["a", "b"], ["c"]];
const loadPage = (page: number) =>
  Promise.resolve({
    data: PAGES[page - 1] ?? [],
    meta: { page, pageSize: 2, total: 3 },
  });

/** The rows a print would get, page by page. */
async function printed({ pages }: ReturnType<typeof exportsOf<string>>) {
  const all: (readonly string[])[] = [];
  for await (const { rows } of pages?.() ?? []) all.push(rows);
  return all;
}

describe("what Export and Print of a list read", () => {
  it("is every page the filters show: Export collects them, Print has one at a time", async () => {
    const both = exportsOf("customers", loadPage, undefined);
    const tell = vi.fn();
    expect(both.exportOptions.fileName).toBe("customers");
    expect(await both.exportOptions.loadRows?.(tell)).toEqual(["a", "b", "c"]);
    expect(tell.mock.calls).toEqual([
      [2, 3],
      [3, 3],
    ]);
    expect(await printed(both)).toEqual(PAGES);
  });

  it("is what the screen says itself, where it does", async () => {
    const both = exportsOf("customers", undefined, {
      fileName: "late customers",
      loadRows: () => Promise.resolve(["d", "e"]),
    });
    expect(both.exportOptions.fileName).toBe("late customers");
    expect(await both.exportOptions.loadRows?.()).toEqual(["d", "e"]);
    expect(await printed(both)).toEqual([["d", "e"]]);
  });

  it("is the rows on screen when the list says nothing", () => {
    expect(exportsOf("customers", undefined, undefined)).toEqual({
      exportOptions: { fileName: "customers" },
      pages: undefined,
    });
  });
});
