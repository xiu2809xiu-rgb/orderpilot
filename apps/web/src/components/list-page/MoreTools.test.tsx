import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataTableColumn } from "@/components/common";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { MoreTools } from "./MoreTools";

const printed = vi.hoisted(() => ({
  signal: undefined as AbortSignal | undefined,
  finish: undefined as (() => void) | undefined,
  calls: 0,
}));

vi.mock("./printDocument", () => ({
  onePage: () => ({}),
  printRows: ({
    signal,
    onProgress,
  }: {
    signal: AbortSignal;
    onProgress: (done: number, total: number) => void;
  }) => {
    printed.calls += 1;
    printed.signal = signal;
    onProgress(200, 1000);
    return new Promise<void>((resolve) => {
      printed.finish = resolve;
    });
  },
}));

beforeAll(async () => {
  await i18n.loadNamespaces(["list-page", "components", "common"]);
});

interface Row {
  id: string;
}
const columns: readonly DataTableColumn<Row>[] = [
  { id: "id", header: "Id", cell: (row) => row.id, exportValue: (r) => r.id },
];
const rows: readonly Row[] = [{ id: "A" }];

function tools(
  props: Partial<React.ComponentProps<typeof MoreTools<Row>>> = {},
) {
  return (
    <MoreTools
      columns={columns}
      rows={rows}
      exportOptions={{
        fileName: "rows",
        loadRows: props.exportOptions?.loadRows,
      }}
      print={{ label: "Print", title: "Rows", filters: [] }}
      {...props}
    />
  );
}

describe("the More menu", () => {
  beforeEach(() => {
    printed.signal = undefined;
    printed.finish = undefined;
    printed.calls = 0;
  });

  it("opens from the keyboard, moves with the arrows and Esc returns focus to More", async () => {
    const user = userEvent.setup();
    render(tools());
    const more = screen.getByRole("button", { name: "More" });
    more.focus();
    await user.keyboard("{Enter}");
    expect(
      await screen.findByRole("menuitem", { name: "Export as CSV" }),
    ).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(
      screen.getByRole("menuitem", { name: "Export as Excel" }),
    ).toHaveFocus();
    await user.keyboard("{End}");
    expect(screen.getByRole("menuitem", { name: "Print" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(more).toHaveFocus();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("keeps a blocked item focusable, described by the reason, and runs nothing on Enter", async () => {
    const user = userEvent.setup();
    const loadRows = vi.fn(() => Promise.resolve(rows));
    render(
      tools({
        exportOptions: { fileName: "rows", loadRows },
        blocked: "The list is still loading.",
      }),
    );
    const more = screen.getByRole("button", { name: "More" });
    expect(more).toBeEnabled();
    more.focus();
    await user.keyboard("{Enter}");
    const csv = await screen.findByRole("menuitem", { name: "Export as CSV" });
    expect(csv).toHaveFocus();
    expect(csv).toHaveAttribute("aria-disabled", "true");
    expect(csv).toHaveAccessibleDescription("The list is still loading.");
    await user.keyboard("{Enter}");
    expect(loadRows).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeVisible();
    await user.keyboard("{End}");
    const print = screen.getByRole("menuitem", { name: "Print" });
    expect(print).toHaveFocus();
    expect(print).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Enter}");
    expect(printed.signal).toBeUndefined();
    expect(printed.calls).toBe(0);
    expect(screen.getByRole("menu")).toBeVisible();
  });

  it("does not start a second print while one is running", async () => {
    const user = userEvent.setup();
    render(tools());
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Print" }));
    expect(
      await screen.findByText("Preparing 200 of 1,000 rows"),
    ).toBeVisible();
    expect(printed.calls).toBe(1);
    await user.click(screen.getByRole("button", { name: "More" }));
    const item = await screen.findByRole("menuitem", {
      name: "Preparing 200 of 1,000 rows",
    });
    expect(item).toHaveAttribute("aria-disabled", "true");
    item.focus();
    await user.keyboard("{Enter}");
    expect(printed.calls).toBe(1);
    expect(screen.getByRole("menu")).toBeVisible();
    await act(async () => {
      printed.finish?.();
      await Promise.resolve();
    });
  });

  it("draws nothing when it has nothing to hold", () => {
    const { container } = render(<MoreTools columns={columns} rows={rows} />);
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    expect(container.querySelector("[role=status]")).toBeNull();
  });

  it("passes axe with the menu open, blocked and not", async () => {
    const user = userEvent.setup();
    const { container, rerender } = render(tools());
    await user.click(screen.getByRole("button", { name: "More" }));
    await screen.findByRole("menu");
    expect(await axeViolations(document.body)).toEqual([]);
    await user.keyboard("{Escape}");
    rerender(tools({ blocked: "The list is still loading." }));
    await user.click(screen.getByRole("button", { name: "More" }));
    await screen.findByRole("menu");
    expect(await axeViolations(document.body)).toEqual([]);
    expect(container).toBeTruthy();
  });

  it("does not cancel a running print when the menu is hidden because a row was ticked", async () => {
    const user = userEvent.setup();
    const { rerender } = render(tools());
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Print" }));
    expect(
      await screen.findByText("Preparing 200 of 1,000 rows"),
    ).toBeVisible();

    rerender(tools({ hidden: true }));
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    expect(printed.signal?.aborted).toBe(false);
    expect(screen.getByText("Preparing 200 of 1,000 rows")).toBeVisible();

    await act(async () => {
      printed.finish?.();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.queryByText("Preparing 200 of 1,000 rows")).toBeNull();
    });
    expect(printed.signal?.aborted).toBe(false);
  });
});
