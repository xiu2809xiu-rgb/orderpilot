import { render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/errors";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { DataTable } from "./DataTable";
import type { TableStatus } from "./DataTableBody";
import { Pagination } from "./Pagination";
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

type Props = ComponentProps<typeof DataTable<Row>>;

const table = (status: TableStatus, over: Partial<Props> = {}) => (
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
    {...over}
  />
);

const blockOf = (cell: Element) =>
  must(cell.querySelector('[data-slot="skeleton"]'));
const bodyRow = () => must(document.querySelector("tbody tr"));

const foot = () => must(document.querySelector(".dt-foot"));
/** Every line of the first cell: whether it is for a phone alone. */
const linesUnderTheFirst = () => {
  const lines = must(bodyRow().firstElementChild).querySelectorAll(
    '[data-slot="skeleton"]',
  );
  return [...lines].map((line) => line.classList.contains("md:hidden"));
};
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
      expect(heading).toHaveAttribute("scope", "col");
      const block = blockOf(heading);
      // As wide as the name, which lies in it unseen.
      expect(block).toHaveTextContent(header);
      expect(block).toHaveAttribute("aria-hidden", "true");
    }
    expect(sortButtons()).toEqual([]);
    expect(await axeViolations(container)).toEqual([]);
  });

  // What the held foot looks like, and that nothing in it can be reached, is
  // the style sheet's: motion.css.test.ts reads the rule.
  it("holds its foot back until the rows are there", () => {
    const { rerender } = render(table("loading"));
    expect(foot()).toHaveClass("dx-late");
    expect(foot()).toHaveAttribute("data-held", "yes");
    rerender(table("ready"));
    expect(foot()).toHaveAttribute("data-held", "no");
  });

  it("holds back no foot of a list that says nothing of a wait", () => {
    render(
      <Pagination
        page={1}
        pageSize={10}
        total={3}
        pageSizes={[10, 25]}
        onPage={() => undefined}
        onPageSize={() => undefined}
      />,
    );
    expect(foot()).toHaveAttribute("data-held", "no");
  });

  it("has in a waiting row the cells of a real one, at the same sides and edges", () => {
    // With a box to tick and a menu, which are pinned to the two ends.
    const ends: Partial<Props> = {
      selection: {
        isSelected: () => false,
        onToggle: () => undefined,
        onTogglePage: () => undefined,
        pageState: "none",
        rowLabel: (row) => row.no,
      },
      rowActions: { header: "Actions", cell: (row) => row.name },
    };
    for (const with_ of [{}, ends]) {
      const looks = (status: TableStatus) => {
        const { unmount } = render(table(status, with_));
        const cells = [...bodyRow().children].map((cell) => cell.className);
        unmount();
        return cells;
      };
      expect(looks("loading")).toEqual(looks("ready"));
    }
  });

  it("stands for figures at the right, where the figures will be", () => {
    const stock: DataTableColumn<Row> = {
      id: "stock",
      header: "In stock",
      kind: "number",
      cell: () => "12",
    };
    render(table("loading", { columns: [...columns, stock] }));
    const side = (cell: Element) => blockOf(cell).classList.contains("ml-auto");
    const heading = (name: string) =>
      screen.getByRole("columnheader", { name });
    expect(side(heading("In stock"))).toBe(true);
    expect(side(heading("Country"))).toBe(false);
    const cells = within(bodyRow() as HTMLElement).getAllByRole("cell");
    expect(cells.slice(2).map(side)).toEqual([false, true]);
  });

  it("stands for a cell of two lines as its column says", () => {
    render(table("loading"));
    expect(screen.getAllByTestId("first line")).toHaveLength(8);
    expect(screen.getAllByTestId("second line")).toHaveLength(8);
  });

  it("stands for the lines a phone has under the first cell", () => {
    render(table("loading"));
    expect(linesUnderTheFirst()).toEqual([false, true, true]);
  });

  it("stands for no more lines there than the table has columns", () => {
    render(table("loading", { columns: columns.slice(0, 2) }));
    expect(linesUnderTheFirst()).toEqual([false, true]);
  });

  it("stands for nothing in a column that most rows leave empty, on a phone neither", () => {
    const [no, name, country] = columns.map(must);
    const late = { ...must(country), placeholder: null };
    render(table("loading", { columns: [must(no), must(name), late] }));
    expect(linesUnderTheFirst()).toEqual([false, true]);
    const [, , cell] = within(bodyRow() as HTMLElement).getAllByRole("cell");
    expect(cell).toBeEmptyDOMElement();
    // Its name is there all the same, for whoever reads the table by its columns.
    blockOf(screen.getByRole("columnheader", { name: "Country" }));
  });

  it.each(["ready", "error", "forbidden"] as const)(
    "waits no longer once it is %s, and never again",
    (then) => {
      const { rerender } = render(table("loading"));
      rerender(table(then));
      const held = () => foot().getAttribute("data-held") === "yes";
      expect(held()).toBe(false);
      expect(sortButtons()).toHaveLength(2);
      rerender(table("loading"));
      expect(held()).toBe(false);
      expect(sortButtons()).toHaveLength(2);
    },
  );
});
