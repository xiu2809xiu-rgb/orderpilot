import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { must } from "@/test/must";
import { load, onAPhone } from "./masterDataTestKit";
import {
  RecordTable,
  type RecordColumn,
  type RecordTableProps,
} from "./RecordTable";

beforeAll(load);
afterEach(() => {
  vi.unstubAllGlobals();
});

interface Row {
  no: string;
  state: string;
  day: string;
  value: string;
}

const COLUMNS: RecordColumn<Row>[] = [
  { id: "no", header: "Order", cell: (row) => row.no },
  { id: "state", header: "Status", cell: (row) => row.state, phone: "under" },
  { id: "day", header: "Ship date", cell: (row) => row.day, phone: "hidden" },
  { id: "value", header: "Value", cell: (row) => row.value, kind: "money" },
];
const ROWS: Row[] = [
  { no: "SO-1", state: "Packing", day: "4 Dec 2026", value: "USD 5.00" },
  { no: "SO-2", state: "Paid", day: "9 Dec 2026", value: "USD 7.00" },
];

const show = (
  columns: RecordColumn<Row>[] = COLUMNS,
  rows: Row[] = ROWS,
  more: Partial<RecordTableProps<Row>> = {},
) =>
  render(
    <RecordTable
      caption="Orders"
      columns={columns}
      rows={rows}
      rowKey={(row) => row.no}
      {...more}
    />,
  );
const heads = () =>
  screen.getAllByRole("columnheader").map((head) => head.textContent);
const firstCells = () =>
  within(screen.getByRole("table", { name: "Orders" }))
    .getAllByRole("row")
    .slice(1)
    .map((row) => must(within(row).getAllByRole("cell")[0]));

describe("a record's list", () => {
  it("shows every column side by side on a laptop", () => {
    show();
    expect(heads()).toEqual(["Order", "Status", "Ship date", "Value"]);
    expect(firstCells().map((cell) => cell.textContent)).toEqual([
      "SO-1",
      "SO-2",
    ]);
    // The room that a second line needs is not kept where there is none.
    expect(screen.getByRole("table")).not.toHaveAttribute("data-stacked");
    expect(document.querySelector(".rec-under")).toBeNull();
  });

  it("puts a column under the first one on a phone, and leaves out what can wait", () => {
    onAPhone();
    show();
    expect(heads()).toEqual(["Order", "Value"]);
    expect(screen.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(
      ["SO-1Packing", "USD 5.00", "SO-2Paid", "USD 7.00"],
    );
    expect(screen.queryByText("4 Dec 2026")).toBeNull();
    // Nothing scrolls any more, so nothing has to stay in place.
    expect(must(firstCells()[0]).className).not.toContain("sticky");
  });

  it("says on a phone what the columns that are left out would, under the first cell", () => {
    const phoneText = ({ day }: Row) => `ships ${day}`;
    show(COLUMNS, ROWS, { phoneText });
    expect(screen.queryByText("ships 4 Dec 2026")).toBeNull();
    cleanup();

    onAPhone();
    show(COLUMNS, ROWS, { phoneText });
    expect(firstCells().map((cell) => cell.textContent)).toEqual([
      "SO-1Packingships 4 Dec 2026",
      "SO-2Paidships 9 Dec 2026",
    ]);
    cleanup();

    // Without a column to draw there, the words alone go under the cell.
    show(
      COLUMNS.filter((column) => column.phone !== "under"),
      ROWS,
      { phoneText },
    );
    expect(must(firstCells()[0]).textContent).toBe("SO-1ships 4 Dec 2026");
    expect(screen.getByRole("table")).toHaveAttribute("data-stacked");
  });

  it("keeps what the head of a column says when a phone leaves the column out", () => {
    const columns = COLUMNS.map((column) =>
      column.kind === "money"
        ? { ...column, headerContent: "Value is hidden" }
        : column,
    );
    const below = () => screen.queryByText("Value is hidden");
    show(columns);
    expect(must(below()).closest("th")).not.toBeNull();
    cleanup();

    onAPhone();
    show(columns);
    expect(must(below()).closest("th")).not.toBeNull();
    cleanup();

    show(
      columns.map((column) =>
        column.kind === "money" ? { ...column, phone: "hidden" } : column,
      ),
    );
    expect(heads()).toEqual(["Order"]);
    expect(must(below()).closest("table")).toBeNull();
  });

  it("keeps the first column in view where a phone has to scroll", () => {
    onAPhone();
    show([
      { id: "no", header: "Order", cell: (row) => row.no },
      { id: "day", header: "Ship date", cell: (row) => row.day },
    ]);
    expect(heads()).toEqual(["Order", "Ship date"]);
    expect(must(firstCells()[0]).className).toContain("sticky");
    // Only the first one: the others pass under it.
    const [, day] = screen.getAllByRole("cell");
    expect(must(day)).toHaveTextContent("4 Dec 2026");
    expect(must(day).className).not.toContain("sticky");
    const [order, date] = screen.getAllByRole("columnheader");
    expect(must(order).className).toContain("left-0");
    expect(must(date).className).not.toContain("left-0");
  });

  it("says in one sentence that there is nothing, and draws no table", () => {
    show(COLUMNS, [], { emptyText: "This customer has no open orders." });
    expect(screen.getByText("This customer has no open orders.")).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
