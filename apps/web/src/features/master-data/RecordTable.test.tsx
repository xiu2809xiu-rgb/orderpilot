import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { must } from "@/test/must";
import { load, onAPhone } from "./masterDataTestKit";
import { RecordTable, type RecordColumn } from "./RecordTable";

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
  emptyText?: string,
) =>
  render(
    <RecordTable
      caption="Orders"
      columns={columns}
      rows={rows}
      rowKey={(row) => row.no}
      {...(emptyText === undefined ? {} : { emptyText })}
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
  });

  it("puts a column under the first one on a phone, and leaves out what can wait", () => {
    onAPhone();
    show();
    expect(heads()).toEqual(["Order", "Value"]);
    expect(firstCells().map((cell) => cell.textContent)).toEqual([
      "SO-1Packing",
      "SO-2Paid",
    ]);
    expect(screen.queryByText("4 Dec 2026")).toBeNull();
    // Nothing scrolls any more, so nothing has to stay in place.
    expect(must(firstCells()[0]).className).not.toContain("sticky");
  });

  it("keeps the first column in view where a phone has to scroll", () => {
    onAPhone();
    show([
      { id: "no", header: "Order", cell: (row) => row.no },
      { id: "day", header: "Ship date", cell: (row) => row.day },
    ]);
    expect(heads()).toEqual(["Order", "Ship date"]);
    expect(must(firstCells()[0]).className).toContain("sticky");
  });

  it("says in one sentence that there is nothing, and draws no table", () => {
    show(COLUMNS, [], "This customer has no open orders.");
    expect(screen.getByText("This customer has no open orders.")).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
