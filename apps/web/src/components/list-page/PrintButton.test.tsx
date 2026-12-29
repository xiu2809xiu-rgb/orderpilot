import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataTableColumn } from "@/components/common";
import { rowPages } from "@/components/common/data-table/useUrlQuery";
import i18n from "@/i18n";
import { watchProgress } from "@/test/watchProgress";
import { PrintButton } from "./PrintButton";

const print = vi.hoisted(() => ({
  calls: 0,
  pages: undefined,
  close: (): void => {
    throw new Error("no print dialog is open");
  },
}));
vi.mock("./printDocument", () => ({
  onePage: (rows: unknown) => ({ onScreen: rows }),
  printRows: ({ pages }: { pages: unknown }) => {
    print.calls += 1;
    print.pages = pages;
    return new Promise<void>((resolve) => {
      print.close = resolve;
    });
  },
}));

beforeAll(async () => {
  await i18n.loadNamespaces(["list-page", "components"]);
});

beforeEach(() => {
  print.calls = 0;
});

interface Row {
  id: string;
}
const ROWS: readonly Row[] = [{ id: "A" }];
const columns: readonly DataTableColumn<Row>[] = [
  { id: "id", header: "Id", cell: (row) => row.id, exportValue: (r) => r.id },
];

describe("the Print button of the bulk bar", () => {
  it("shows its ring until the print dialog has closed, and takes no second press", async () => {
    const user = userEvent.setup();
    render(
      <PrintButton
        label="Print"
        title="Rows"
        filters={[]}
        columns={columns}
        rows={ROWS}
      />,
    );
    const button = screen.getByRole("button", { name: "Print" });
    const seen = watchProgress(button);
    await user.click(button);
    expect(button).toHaveAttribute("data-progress", "working");
    await user.click(button);
    expect(print.calls).toBe(1);
    act(() => {
      print.close();
    });
    await waitFor(() => {
      expect(seen).toEqual(["at rest", "working", "at rest"]);
    });
  });

  const all = rowPages<Row>(() => new Promise(() => undefined));
  it.each([
    ["every row the filter shows, where the list can get them", all, all],
    ["the rows on screen, where it cannot", undefined, { onScreen: ROWS }],
  ])("prints %s", async (_, pages, printed) => {
    const user = userEvent.setup();
    render(
      <PrintButton
        label="Print"
        title="Rows"
        filters={[]}
        columns={columns}
        rows={ROWS}
        pages={pages && (() => pages)}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Print" }));
    expect(print.calls).toBe(1);
    expect(print.pages).toEqual(printed);
    act(() => {
      print.close();
    });
  });
});
