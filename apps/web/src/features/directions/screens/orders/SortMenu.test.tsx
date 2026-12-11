import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SortMenu } from "./SortMenu";
import { loadNamespaces } from "./ordersTestKit";

beforeAll(loadNamespaces);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the Sort menu", () => {
  it("sorts by a field that never draws its own column, such as the ship date", async () => {
    const onSort = vi.fn();
    const user = userEvent.setup();
    render(<SortMenu sort={null} onSort={onSort} valueHidden={false} />);
    expect(screen.getByRole("button", { name: "Sort" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Sort" }));
    await user.click(screen.getByRole("menuitem", { name: "Ship date" }));
    expect(onSort).toHaveBeenCalledWith("shipmentDate");
  });

  it("says which field and which way in the trigger's own words", () => {
    render(
      <SortMenu
        sort={{ id: "shipmentDate", direction: "asc" }}
        onSort={vi.fn()}
        valueHidden={false}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Sort: Ship date" }),
    ).toBeVisible();
  });

  it("names the field and the direction for a screen reader, on the field already sorted", async () => {
    const user = userEvent.setup();
    render(
      <SortMenu
        sort={{ id: "shipmentDate", direction: "desc" }}
        onSort={vi.fn()}
        valueHidden={false}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Sort: Ship date" }));
    expect(
      screen.getByRole("menuitem", { name: "Ship date, descending" }),
    ).toBeVisible();
  });

  it("leaves Value off for a role that may not see amounts, the same rule its column's header follows", async () => {
    const user = userEvent.setup();
    render(<SortMenu sort={null} onSort={vi.fn()} valueHidden={true} />);
    await user.click(screen.getByRole("button", { name: "Sort" }));
    expect(screen.queryByRole("menuitem", { name: "Value" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: "Ship date" })).toBeVisible();
  });
});
