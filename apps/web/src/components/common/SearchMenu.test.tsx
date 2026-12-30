import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { SearchMenu, type SearchOption } from "./SearchMenu";

const PEOPLE: SearchOption[] = [
  { value: "u-1", label: "Asha Rao" },
  { value: "u-2", label: "Ben Koh" },
  { value: "u-3", label: "Asha Lim", code: "Night shift" },
];

const asked = vi.fn();

/** The rows whose words are heavier, as the chosen one's are. */
const heavy = () =>
  rows()
    .filter((row) => row.querySelector(".font-medium"))
    .map((row) => row.textContent);

/** The field over a value of its own, as a page holds it. */
function Held({ start = "" }: { start?: string }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <label htmlFor="person">Person</label>
      <SearchMenu
        id="person"
        label="Person"
        value={value}
        allLabel="Anyone"
        options={PEOPLE}
        searchLabel="Find a person"
        emptyLabel="Nobody matches."
        onChange={(next) => {
          asked(next);
          setValue(next);
        }}
      />
    </>
  );
}

const field = () => screen.getByRole("combobox", { name: "Person" });
/** The list while it is open. The box that searches it is a combobox too. */
const list = () => screen.getByRole("dialog", { name: "Person" });
const rows = () => within(list()).getAllByRole("option");
const words = () => rows().map((row) => row.textContent);
const ticked = () =>
  rows()
    .filter(
      (row) => !must(row.querySelector("svg")).classList.contains("invisible"),
    )
    .map((row) => row.textContent);

beforeEach(() => {
  asked.mockClear();
});

describe("a choice from a list too long to scan", () => {
  it("opens with its search box ready, and takes the row that is pressed", async () => {
    const user = userEvent.setup();
    render(<Held />);
    expect(field()).toHaveTextContent(/^Anyone$/);
    await user.click(field());
    expect(within(list()).getByPlaceholderText("Find a person")).toHaveFocus();
    expect(words()).toEqual([
      "Anyone",
      "Asha Rao",
      "Ben Koh",
      "Asha LimNight shift",
    ]);
    expect(ticked()).toEqual(["Anyone"]);
    expect(heavy()).toEqual(["Anyone"]);
    await user.click(screen.getByRole("option", { name: "Ben Koh" }));
    expect(asked.mock.calls).toEqual([["u-2"]]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field()).toHaveTextContent(/^Ben Koh$/);
    expect(field()).toHaveFocus();
  });

  it("is used by keyboard alone: type, Enter", async () => {
    const user = userEvent.setup();
    render(<Held />);
    await user.tab();
    await user.keyboard("{Enter}");
    await user.keyboard("asha");
    expect(words()).toEqual(["Asha Rao", "Asha LimNight shift"]);
    await user.keyboard("{ArrowDown}{Enter}");
    expect(asked.mock.calls).toEqual([["u-3"]]);
    expect(field()).toHaveFocus();
  });

  it("finds a row by its value too, which the row may not show", async () => {
    const user = userEvent.setup();
    render(<Held />);
    await user.click(field());
    await user.keyboard("u-2");
    expect(words()).toEqual(["Ben Koh"]);
  });

  it("leaves the choice as it was after Escape, and begins a new search the next time", async () => {
    const user = userEvent.setup();
    render(<Held start="u-1" />);
    await user.click(field());
    expect(ticked()).toEqual(["Asha Rao"]);
    await user.keyboard("ben{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(asked).not.toHaveBeenCalled();
    expect(field()).toHaveTextContent(/^Asha Rao$/);
    expect(field()).toHaveFocus();
    await user.click(field());
    expect(within(list()).getByPlaceholderText("Find a person")).toHaveValue(
      "",
    );
    expect(rows()).toHaveLength(4);
  });

  it("takes a choice back with its first row", async () => {
    const user = userEvent.setup();
    render(<Held start="u-1" />);
    await user.click(field());
    await user.click(screen.getByRole("option", { name: "Anyone" }));
    expect(asked.mock.calls).toEqual([[""]]);
    expect(field()).toHaveTextContent(/^Anyone$/);
  });

  it("says a value that none of the rows has: it still narrows the page", async () => {
    const user = userEvent.setup();
    render(<Held start="u-9" />);
    expect(field()).toHaveTextContent(/^u-9$/);
    await user.click(field());
    expect(ticked()).toEqual([]);
  });

  it("says so when nobody matches", async () => {
    const user = userEvent.setup();
    render(<Held />);
    await user.click(field());
    await user.keyboard("zzz");
    expect(within(list()).queryByRole("option")).toBeNull();
    expect(within(list()).getByText("Nobody matches.")).toBeVisible();
  });

  it("has no accessibility violations, open or closed", async () => {
    const user = userEvent.setup();
    render(<Held start="u-3" />);
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(field());
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
