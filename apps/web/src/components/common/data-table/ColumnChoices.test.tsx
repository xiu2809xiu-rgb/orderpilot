import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { ColumnChoices } from "./ColumnChoices";
import { arrangeColumns } from "./columnOrder";
import type { DataTableColumn } from "./types";

// The list of columns stands in a popover of the shared tables and in the
// Filters panel of Orders. A column goes up or down by a press, so the button
// that was pressed must still have the keyboard's place after its row moved.

const column = (
  id: string,
  header: string,
  more: Partial<DataTableColumn<object>> = {},
): DataTableColumn<object> => ({ id, header, cell: () => null, ...more });

const COLUMNS = [
  column("no", "Number", { hideable: false }),
  column("name", "Name"),
  column("place", "Place"),
  column("total", "Total"),
];

const reset = vi.fn();

function Held({ titleHidden }: { titleHidden?: boolean }) {
  const [order, setOrder] = useState<string[] | null>(null);
  return (
    <ColumnChoices
      columns={arrangeColumns(COLUMNS, order)}
      visible={new Set(["no", "name", "place", "total"])}
      onVisibleChange={vi.fn()}
      onOrderChange={setOrder}
      onReset={reset}
      titleHidden={titleHidden}
    />
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const listed = () =>
  screen.getAllByRole("checkbox").map((box) => box.getAttribute("id"));
/** The columns' names from the top of the list to its foot. */
const names = () =>
  within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((row) => row.textContent);

beforeAll(async () => {
  await i18n.loadNamespaces("components");
});

describe("the list of columns", () => {
  it("keeps the keyboard's place on the button that was pressed, down as well as up", async () => {
    const user = userEvent.setup();
    render(<Held />);
    expect(names()).toEqual(["Name", "Place", "Total"]);
    await user.click(button("Move Name down"));
    expect(names()).toEqual(["Place", "Name", "Total"]);
    // Going down it is the row itself that moves. A moved row loses the focus, and React gives it back.
    expect(button("Move Name down")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(names()).toEqual(["Place", "Total", "Name"]);
    expect(button("Move Name down")).toHaveFocus();
    // At the foot of the list the button does nothing and keeps its place.
    expect(button("Move Name down")).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Enter}");
    expect(names()).toEqual(["Place", "Total", "Name"]);
    expect(button("Move Name down")).toHaveFocus();
    await user.click(button("Move Name up"));
    expect(names()).toEqual(["Place", "Name", "Total"]);
    expect(button("Move Name up")).toHaveFocus();
  });

  it("offers no way past either end, and leaves the record number out", () => {
    render(<Held />);
    expect(
      screen
        .getAllByRole("button", { name: /^Move / })
        .filter((one) => one.getAttribute("aria-disabled") === "true")
        .map((one) => one.getAttribute("aria-label")),
    ).toEqual(["Move Name up", "Move Total down"]);
    expect(listed()).toHaveLength(3);
    expect(screen.queryByRole("checkbox", { name: "Number" })).toBeNull();
  });

  it.each([
    [undefined, false],
    [true, true],
  ])(
    "is named by its title, which is only heard when told so (%s)",
    (titleHidden, heard) => {
      render(<Held titleHidden={titleHidden} />);
      expect(
        screen.getByRole("list", { name: "Show and order columns" }),
      ).toBeVisible();
      const title = screen.getByText("Show and order columns");
      expect(title.classList.contains("sr-only")).toBe(heard);
    },
  );

  it("goes back to the usual columns with one press", async () => {
    const user = userEvent.setup();
    render(<Held />);
    await user.click(button("Reset columns"));
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
