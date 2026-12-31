import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FolderArchive } from "lucide-react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataTableColumn } from "@/components/common";
import { Toaster } from "@/components/common/Toaster";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { MoreTools } from "./MoreTools";

const printed = vi.hoisted(() => ({
  signal: undefined as AbortSignal | undefined,
  ready: undefined as (() => void) | undefined,
  finish: undefined as (() => void) | undefined,
  calls: 0,
}));

vi.mock("./printDocument", () => ({
  onePage: () => ({}),
  printRows: ({
    signal,
    onProgress,
    onReady,
  }: {
    signal: AbortSignal;
    onProgress: (done: number, total: number) => void;
    onReady: () => void;
  }) => {
    printed.calls += 1;
    printed.signal = signal;
    printed.ready = onReady;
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
    <>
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
      <Toaster />
    </>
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
    await screen.findByRole("menu");
    for (const name of ["Export as CSV", "Export as Excel", "Print"]) {
      const item = screen.getByRole("menuitem", { name });
      expect(item).toHaveFocus();
      expect(item).toHaveAttribute("aria-disabled", "true");
      expect(item).toHaveAccessibleDescription("The list is still loading.");
      await user.keyboard("{Enter}");
      expect(screen.getByRole("menu")).toBeVisible();
      await user.keyboard("{ArrowDown}");
    }
    expect(loadRows).not.toHaveBeenCalled();
    expect(printed.calls).toBe(0);
  });

  it("draws a line between Export and Print, and none when it holds only one of them", async () => {
    const user = userEvent.setup();
    const { rerender } = render(tools());
    await user.click(screen.getByRole("button", { name: "More" }));
    await screen.findByRole("menu");
    expect(screen.getAllByRole("separator")).toHaveLength(1);
    rerender(tools({ print: undefined }));
    expect(screen.getAllByRole("menuitem")).toHaveLength(2);
    expect(screen.queryByRole("separator")).toBeNull();
    rerender(tools({ exportOptions: undefined }));
    expect(screen.getAllByRole("menuitem")).toHaveLength(1);
    expect(screen.queryByRole("separator")).toBeNull();
  });

  it("runs what the page adds once, after the menu has given the focus back", async () => {
    const user = userEvent.setup();
    const focusAt: (Element | null)[] = [];
    render(
      tools({
        extra: {
          label: "Audit pack",
          icon: FolderArchive,
          onRun: () => {
            focusAt.push(document.activeElement);
          },
        },
      }),
    );
    const more = screen.getByRole("button", { name: "More" });
    await user.click(more);
    await user.click(
      await screen.findByRole("menuitem", { name: "Audit pack" }),
    );
    // A dialog that opens now finds its way back to the button.
    await waitFor(() => {
      expect(focusAt).toEqual([more]);
    });
    expect(screen.queryByRole("menu")).toBeNull();
    // Opened again and left alone, it does not run a second time.
    await user.click(more);
    await screen.findByRole("menu");
    await user.keyboard("{Escape}");
    expect(more).toHaveFocus();
    await Promise.resolve();
    expect(focusAt).toHaveLength(1);
  });

  it("holds back Export and Print, and not what the page adds, while the rows are on their way", async () => {
    const user = userEvent.setup();
    const onRun = vi.fn();
    render(
      tools({
        blocked: "The list is still loading.",
        extra: { label: "Audit pack", icon: FolderArchive, onRun },
      }),
    );
    await user.click(screen.getByRole("button", { name: "More" }));
    const item = await screen.findByRole("menuitem", { name: "Audit pack" });
    expect(item).not.toHaveAttribute("aria-disabled");
    expect(item).not.toHaveAccessibleDescription();
    await user.click(item);
    await waitFor(() => {
      expect(onRun).toHaveBeenCalledOnce();
    });
  });

  it("draws a line above what the page adds, and none when it stands alone", async () => {
    const user = userEvent.setup();
    const extra = {
      label: "Audit pack",
      icon: FolderArchive,
      onRun: () => undefined,
    };
    const { rerender } = render(tools({ extra, print: undefined }));
    await user.click(screen.getByRole("button", { name: "More" }));
    await screen.findByRole("menu");
    expect(screen.getAllByRole("separator")).toHaveLength(1);
    rerender(tools({ extra, exportOptions: undefined }));
    expect(screen.getAllByRole("separator")).toHaveLength(1);
    rerender(tools({ extra, exportOptions: undefined, print: undefined }));
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Audit pack"]);
    expect(screen.queryByRole("separator")).toBeNull();
  });

  it("does not start a second print while one is running", async () => {
    const user = userEvent.setup();
    render(tools());
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Print" }));
    // How far it is stands in the corner: nothing in the toolbar moves.
    expect(await screen.findByText("200 of 1,000 rows")).toBeVisible();
    expect(
      screen.getByRole("progressbar", { name: "Preparing the print view" }),
    ).toHaveAttribute("aria-valuenow", "20");
    expect(printed.calls).toBe(1);
    await user.click(screen.getByRole("button", { name: "More" }));
    const item = await screen.findByRole("menuitem", { name: "Print" });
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
    expect(container).toBeEmptyDOMElement();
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
    expect(await screen.findByText("200 of 1,000 rows")).toBeVisible();

    rerender(tools({ hidden: true }));
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    expect(printed.signal?.aborted).toBe(false);
    expect(screen.getByText("200 of 1,000 rows")).toBeVisible();

    await act(async () => {
      printed.finish?.();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.queryByText("200 of 1,000 rows")).toBeNull();
    });
    expect(printed.signal?.aborted).toBe(false);
  });

  it("cancels a running print when the list is left, and its card goes at once", async () => {
    const user = userEvent.setup();
    const { rerender } = render(tools());
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Print" }));
    expect(await screen.findByText("200 of 1,000 rows")).toBeVisible();

    rerender(<Toaster />);
    expect(printed.signal?.aborted).toBe(true);
    await waitFor(() => {
      expect(screen.queryByText("200 of 1,000 rows")).toBeNull();
    });
  });

  it("puts its card away when the dialog opens, and takes no second print until that has closed", async () => {
    const user = userEvent.setup();
    render(tools());
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Print" }));
    expect(await screen.findByText("200 of 1,000 rows")).toBeVisible();
    act(() => {
      printed.ready?.();
    });
    expect(screen.queryByText("200 of 1,000 rows")).toBeNull();
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(
      await screen.findByRole("menuitem", { name: "Print" }),
    ).toHaveAttribute("aria-disabled", "true");
    await act(async () => {
      printed.finish?.();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(
        screen.getByRole("menuitem", { name: "Print" }),
      ).not.toHaveAttribute("aria-disabled");
    });
  });
});
