import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { BulkActionBar } from "./BulkActionBar";
import { loadNamespaces, makeRow } from "./ordersTestKit";
import type { OrderRow } from "./orderRow";

// PrintButton reads the "list-page" namespace, which the shared
// loadNamespaces() does not carry: with no Suspense boundary around this
// bare render, i18next's own suspense, on a namespace never loaded before,
// would otherwise render nothing at all rather than throw.
beforeAll(async () => {
  await loadNamespaces();
  await i18n.loadNamespaces("list-page");
});

afterEach(() => {
  vi.restoreAllMocks();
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
    const rows = [makeRow()];
    // jsdom has no object URLs; the click only needs to run without throwing.
    const createObjectURL = vi.fn(() => "blob:mock");
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL,
      revokeObjectURL: vi.fn(),
    });
    render(
      <BulkActionBar
        count={1}
        rows={rows}
        columns={columns}
        title="Orders"
        filters={["Past due"]}
        onClear={onClear}
      />,
    );
    expect(screen.getByText("1 selected")).toBeVisible();
    expect(screen.getByRole("button", { name: "Print" })).toBeVisible();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Export" }));
    await user.click(screen.getByRole("menuitem", { name: "Export as CSV" }));
    await waitFor(() => {
      expect(createObjectURL).toHaveBeenCalledOnce();
    });
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(onClear).toHaveBeenCalledOnce();
  });
});
