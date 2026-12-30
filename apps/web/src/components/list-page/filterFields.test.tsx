import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { choose, rowsOf } from "@/test/choose";
import { FilterLookup } from "./FilterLookup";
import { FilterSelect } from "./FilterSelect";

// The two dropdowns of a list's bar. What they are built on has tests of its
// own (SelectMenu, SearchMenu): these are about what the bar adds to them.

const BRANDS = [
  { value: "dell", label: "Dell" },
  { value: "hp", label: "HP" },
];
const told = vi.fn();

const select = (more: Partial<ComponentProps<typeof FilterSelect>> = {}) => (
  <FilterSelect
    label="Brand"
    allLabel="All brands"
    value=""
    options={BRANDS}
    onChange={told}
    {...more}
  />
);
const lookup = (more: Partial<ComponentProps<typeof FilterLookup>> = {}) => (
  <FilterLookup
    label="Brand"
    allLabel="All brands"
    value=""
    options={BRANDS}
    onChange={told}
    {...more}
  />
);
const field = () => screen.getByRole("combobox", { name: "Brand" });

beforeAll(async () => {
  await i18n.loadNamespaces("list-page");
});
beforeEach(() => {
  told.mockClear();
});

describe.each([
  ["a filter from a few", select],
  ["a filter from a long list", lookup],
])("%s", (_, drawn) => {
  it("offers every option, and tells the list the value", async () => {
    render(drawn());
    expect(field()).toHaveTextContent(/^All brands$/);
    await choose(userEvent, field(), "HP");
    expect(told.mock.calls).toEqual([["hp"]]);
  });

  it("is taken back by its first row, which leaves nothing in the address", async () => {
    render(drawn({ value: "dell" }));
    expect(field()).toHaveTextContent(/^Dell$/);
    await choose(userEvent, field(), "All brands");
    expect(told.mock.calls).toEqual([[undefined]]);
  });

  it("fills its column only behind More filters", () => {
    const view = render(drawn());
    expect(field()).not.toHaveClass("lp-wide");
    view.rerender(drawn({ showLabel: true }));
    expect(field()).toHaveClass("lp-wide");
  });
});

describe("a filter whose value came with a link", () => {
  it("says a value that the options do not have, in words when it can, and keeps it in the list", async () => {
    const view = render(select({ value: "dell,hp" }));
    expect(field()).toHaveTextContent(/^dell,hp$/);
    view.rerender(
      select({
        value: "dell,hp",
        describe: (value) => `${String(value.split(",").length)} brands`,
      }),
    );
    expect(field()).toHaveTextContent(/^2 brands$/);
    expect(await rowsOf(userEvent, field())).toEqual([
      "All brands",
      "2 brands",
      "Dell",
      "HP",
    ]);
  });
});

describe("a filter that can be searched", () => {
  it("says so when nothing matches", async () => {
    render(lookup());
    await userEvent.click(field());
    await userEvent.type(
      screen.getByPlaceholderText("Search Brand"),
      "nothing like it",
    );
    expect(screen.queryByRole("option")).toBeNull();
    expect(
      screen.getByText(i18n.t("list-page:filters.lookupEmpty")),
    ).toBeVisible();
  });
});
