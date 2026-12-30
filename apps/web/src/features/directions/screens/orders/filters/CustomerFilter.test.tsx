import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { loadNamespaces } from "../ordersTestKit";
import { CustomerFilter } from "./CustomerFilter";

const OPTIONS = [
  { no: "C-0002", name: "Alpha Traders" },
  { no: "C-0001", name: "Beta Stores" },
];

const asked = vi.fn();

/** The filter over an address of its own, as the workspace holds it. */
function Held({ start = null }: { start?: string | null }) {
  const [value, setValue] = useState(start);
  return (
    <CustomerFilter
      options={OPTIONS}
      value={value}
      onChange={(customer) => {
        asked(customer);
        setValue(customer);
      }}
    />
  );
}

const field = () => screen.getByRole("combobox", { name: "Customer" });
/** The list while it is open. The field that searches it is a combobox too. */
const list = () => screen.getByRole("dialog", { name: "Customer" });
const names = () =>
  within(list())
    .getAllByRole("option")
    .map((option) => option.textContent);
/** The names that have their tick showing. */
const ticked = () =>
  within(list())
    .getAllByRole("option")
    .filter(
      (option) =>
        !must(option.querySelector("svg")).classList.contains("invisible"),
    )
    .map((option) => option.textContent);

beforeAll(loadNamespaces);

beforeEach(() => {
  asked.mockClear();
});

describe("the customers in the Filters panel", () => {
  it("are chosen by name and asked for by number, and the list closes", async () => {
    const user = userEvent.setup();
    render(<Held />);
    expect(field()).toHaveTextContent(/^All customers$/);
    expect(field()).toHaveAttribute("aria-expanded", "false");
    await user.click(field());
    expect(
      screen.getByLabelText("Customer", { selector: "button" }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(names()).toEqual([
      "All customers",
      "Alpha TradersC-0002",
      "Beta StoresC-0001",
    ]);
    expect(ticked()).toEqual(["All customers"]);
    await user.click(screen.getByRole("option", { name: /Beta Stores/ }));
    expect(asked.mock.calls).toEqual([["C-0001"]]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field()).toHaveTextContent(/^Beta Stores$/);
  });

  it("have the chosen one ticked, and All customers takes the filter off", async () => {
    const user = userEvent.setup();
    render(<Held start="C-0002" />);
    await user.click(field());
    expect(ticked()).toEqual(["Alpha TradersC-0002"]);
    await user.click(screen.getByRole("option", { name: "All customers" }));
    expect(asked.mock.calls).toEqual([[null]]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field()).toHaveTextContent(/^All customers$/);
  });

  it("are found by a part of the name or of the number", async () => {
    const user = userEvent.setup();
    render(<Held />);
    await user.click(field());
    const search = within(list()).getByPlaceholderText("Find a customer");
    await user.type(search, "beta");
    expect(names()).toEqual(["Beta StoresC-0001"]);
    await user.clear(search);
    await user.type(search, "0002");
    expect(names()).toEqual(["Alpha TradersC-0002"]);
    await user.clear(search);
    await user.type(search, "zzz");
    expect(within(list()).queryByRole("option")).toBeNull();
    expect(within(list()).getByText("No customer matches.")).toBeVisible();
  });

  it("say the number when no order here is of that customer: it still narrows the list", () => {
    render(<Held start="C-0099" />);
    expect(field()).toHaveTextContent(/^C-0099$/);
  });

  it("have no accessibility violations with the list open", async () => {
    const user = userEvent.setup();
    render(<Held start="C-0002" />);
    await user.click(field());
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
