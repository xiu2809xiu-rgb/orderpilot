import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/errors";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { DataTable } from "./DataTable";
import type { TableStatus } from "./DataTableBody";
import { DEFAULT_QUERY, type DataTableColumn } from "./types";

interface Row {
  no: string;
  name: string;
  country: string;
}

const columns: DataTableColumn<Row>[] = [
  { id: "no", header: "Number", cell: (r) => r.no, sortable: true },
  {
    id: "name",
    header: "Customer",
    cell: (r) => r.name,
    sortable: true,
    placeholder: (
      <>
        <Skeleton data-testid="first line" />
        <Skeleton data-testid="second line" />
      </>
    ),
  },
  { id: "country", header: "Country", cell: (r) => r.country },
];
const ROWS: Row[] = [
  { no: "C-0001", name: "Vellamar Network Stores", country: "India" },
];

const table = (status: TableStatus) => (
  <DataTable
    tableId="waiting"
    caption="Customers"
    columns={columns}
    rows={status === "ready" ? ROWS : []}
    total={status === "ready" ? 1 : 0}
    status={status}
    error={
      status === "error"
        ? new ApiError("INTERNAL_ERROR", "It failed.", 500, "trace-1")
        : undefined
    }
    query={{ ...DEFAULT_QUERY, pageSize: 10 }}
    onQueryChange={() => undefined}
    rowKey={(row) => row.no}
  />
);

const foot = () => must(document.querySelector(".dt-foot"));
const nextPage = () =>
  screen.getByRole("button", { name: "Next page", hidden: true });
const sortButtons = () =>
  screen
    .getAllByRole("columnheader")
    .filter((heading) => heading.querySelector("button"));

beforeEach(() => {
  localStorage.clear();
});

describe("a table whose first rows are on their way", () => {
  it("names its columns to a screen reader, and shows a block for each name", async () => {
    const { container } = render(table("loading"));
    for (const { header } of columns) {
      const heading = screen.getByRole("columnheader", { name: header });
      const block = must(heading.querySelector('[data-slot="skeleton"]'));
      // As wide as the name, which lies in it unseen.
      expect(block).toHaveTextContent(header);
      expect(block).toHaveAttribute("aria-hidden", "true");
    }
    expect(sortButtons()).toEqual([]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("holds its foot back, and nothing in it can be reached", () => {
    const { rerender } = render(table("loading"));
    expect(foot()).toHaveAttribute("data-held");
    expect(nextPage().closest("[inert]")).not.toBeNull();
    rerender(table("ready"));
    expect(foot()).not.toHaveAttribute("data-held");
    expect(nextPage().closest("[inert]")).toBeNull();
  });

  it("stands for a cell of two lines as its column says", () => {
    render(table("loading"));
    expect(screen.getAllByTestId("first line")).toHaveLength(8);
    expect(screen.getAllByTestId("second line")).toHaveLength(8);
  });

  it("stands for the lines a phone has under the first cell", () => {
    render(table("loading"));
    const [first] = screen.getAllByRole("cell", { hidden: true });
    const lines = must(first).querySelectorAll('[data-slot="skeleton"]');
    expect(
      [...lines].map((line) => line.classList.contains("md:hidden")),
    ).toEqual([false, true, true]);
  });

  it.each(["ready", "error", "forbidden"] as const)(
    "waits no longer once it is %s, and never again",
    (then) => {
      const { rerender } = render(table("loading"));
      rerender(table(then));
      const held = () => foot().hasAttribute("data-held");
      expect(held()).toBe(false);
      expect(sortButtons()).toHaveLength(2);
      rerender(table("loading"));
      expect(held()).toBe(false);
      expect(sortButtons()).toHaveLength(2);
    },
  );
});
