import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { DataTableColumn } from "@/components/common";
import i18n from "@/i18n";
import { watchProgress } from "@/test/watchProgress";
import { PrintButton } from "./PrintButton";

const print = vi.hoisted(() => ({
  calls: 0,
  close: (): void => {
    throw new Error("no print dialog is open");
  },
}));
vi.mock("./printDocument", () => ({
  onePage: () => ({}),
  printRows: () => {
    print.calls += 1;
    return new Promise<void>((resolve) => {
      print.close = resolve;
    });
  },
}));

beforeAll(async () => {
  await i18n.loadNamespaces(["list-page", "components"]);
});

interface Row {
  id: string;
}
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
        rows={[{ id: "A" }]}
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
});
