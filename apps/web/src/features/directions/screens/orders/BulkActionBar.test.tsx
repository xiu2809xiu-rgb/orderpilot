import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BulkActionBar } from "./BulkActionBar";
import { loadNamespaces, makeRow } from "./ordersTestKit";
import type { OrderRow } from "./orderRow";

beforeAll(loadNamespaces);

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
      <BulkActionBar count={0} rows={[]} columns={columns} onClear={vi.fn()} />,
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says how many are ticked, and offers Export CSV and Clear", async () => {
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
        onClear={onClear}
      />,
    );
    expect(screen.getByText("1 selected")).toBeVisible();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(onClear).toHaveBeenCalledOnce();
  });
});
