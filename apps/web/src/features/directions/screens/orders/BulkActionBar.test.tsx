import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { held } from "@/test/held";
import { BulkActionBar } from "./BulkActionBar";
import { loadNamespaces, makeRow } from "./ordersTestKit";
import type { OrderRow } from "./orderRow";

const excel = vi.hoisted(() => ({ until: Promise.resolve() }));
vi.mock("@/components/common/data-table/export/excel", () => ({
  toXlsx: async (_: unknown, rows: readonly { orderNo: string }[]) => {
    await excel.until;
    return rows.map(({ orderNo }) => orderNo).join();
  },
}));
const files = vi.hoisted(() => [] as string[][]);
vi.mock("@/components/common/data-table/export/download", () => ({
  CSV_MIME: "text/csv",
  XLSX_MIME: "xlsx",
  downloadFile: (...file: string[]) => files.push(file),
}));

// PrintButton reads the "list-page" namespace, which the shared
// loadNamespaces() does not carry: with no Suspense boundary around this
// bare render, i18next's own suspense, on a namespace never loaded before,
// would otherwise render nothing at all rather than throw.
beforeAll(async () => {
  await loadNamespaces();
  await i18n.loadNamespaces("list-page");
});

afterEach(() => {
  files.length = 0;
});

const columns = [
  {
    id: "orderNo",
    header: "Order",
    cell: () => null,
    exportValue: (r: OrderRow) => r.orderNo,
  },
];

describe("the bulk-action bar", () => {
  it("draws nothing while no row is ticked", () => {
    render(
      <BulkActionBar
        count={0}
        rows={[]}
        columns={columns}
        title="Orders"
        filters={[]}
        onClear={vi.fn()}
      />,
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says how many are ticked, and offers Export, Print and Clear", async () => {
    const onClear = vi.fn();
    render(
      <BulkActionBar
        count={1}
        rows={[makeRow()]}
        columns={columns}
        title="Orders"
        filters={["Past due"]}
        onClear={onClear}
      />,
    );
    const count = screen.getByText("1 ticked");
    expect(count).toBeVisible();
    // The live region is just the count, not the whole bar: a screen reader
    // announcing it on every tick should not also re-announce Export,
    // Print and Clear as if they had changed too. The bar itself is a
    // labelled group, not something assistive tech treats as a live
    // announcement in its own right.
    expect(screen.getByRole("status")).toBe(count);
    expect(
      screen.getByRole("group", { name: "Actions for the ticked orders" }),
    ).toContainElement(count);
    expect(screen.getByRole("button", { name: "Print" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Export" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onClear).toHaveBeenCalledOnce();
  });

  it("puts the ticked orders in a file, and takes no second export until it is there", async () => {
    const book = held();
    excel.until = book.promise;
    const [one, two] = ["SO-2042", "SO-2043"];
    render(
      <BulkActionBar
        count={2}
        rows={[makeRow({ orderNo: one }), makeRow({ orderNo: two })]}
        columns={columns}
        title="Orders"
        filters={[]}
        onClear={vi.fn()}
      />,
    );
    const user = userEvent.setup();
    const choose = async (name: string) => {
      await user.click(screen.getByRole("button", { name: "Export" }));
      await user.click(screen.getByRole("menuitem", { name }));
    };
    await choose("Export as Excel");
    await user.click(screen.getByRole("button", { name: "Export" }));
    for (const name of ["Export as CSV", "Export as Excel"]) {
      const item = screen.getByRole("menuitem", { name });
      expect(item).toHaveAttribute("aria-disabled", "true");
      await user.click(item);
    }
    // The menu holds the two and no more: every ticked order goes in, on whichever page it stands.
    expect(screen.getByRole("menu")).toHaveTextContent(
      /^Export as CSVExport as Excel$/,
    );
    await user.keyboard("{Escape}");
    expect(files).toEqual([]);
    book.release();
    await waitFor(() => {
      expect(files).toEqual([["orders.xlsx", `${one},${two}`, "xlsx"]]);
    });
    await choose("Export as CSV");
    await waitFor(() => {
      expect(files).toHaveLength(2);
    });
    expect(files[1]).toEqual([
      "orders.csv",
      expect.stringMatching(/Order\r?\nSO-2042\r?\nSO-2043/),
      "text/csv",
    ]);
  });
});
