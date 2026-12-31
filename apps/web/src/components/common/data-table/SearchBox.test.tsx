import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import i18n from "@/i18n";
import { SearchBox } from "./SearchBox";

const PAUSE = 300;

beforeAll(async () => {
  await i18n.loadNamespaces("components");
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** A list that keeps its search as the address does, and what it asked its server for. */
function renderBox(
  props: { min?: number; placeholder?: string } = {},
  first = "",
) {
  const asked: string[] = [];
  let change: (search: string) => void = () => undefined;
  function List() {
    const [search, setSearch] = useState(first);
    change = setSearch;
    return (
      <SearchBox
        value={search}
        debounceMs={PAUSE}
        onSearch={(next) => {
          asked.push(next);
          setSearch(next);
        }}
        {...props}
      />
    );
  }
  render(<List />);
  const box = screen.getByRole<HTMLInputElement>("searchbox", {
    name: "Search",
  });
  return {
    box,
    asked,
    type: (text: string) => {
      fireEvent.change(box, { target: { value: text } });
      act(() => {
        vi.advanceTimersByTime(PAUSE);
      });
    },
    /** The page changes the search by itself, as Clear does. */
    setFromThePage: (search: string) => {
      act(() => {
        change(search);
      });
    },
  };
}

describe("the search of a list", () => {
  it("says what it finds while it is empty, or how it is used", () => {
    renderBox({ placeholder: "PO number or company" });
    expect(screen.getByPlaceholderText("PO number or company")).toBeVisible();
  });

  it("says how it is used in a list that names nothing", () => {
    renderBox();
    expect(screen.getByPlaceholderText("Type to search")).toBeVisible();
  });

  it("asks for a single character where the list's API takes one", () => {
    const { type, asked } = renderBox();
    type("a");
    type("ab");
    expect(asked).toEqual(["a", "ab"]);
  });

  it("asks for nothing until there is as much as the API takes, blanks aside", () => {
    const { type, asked, box } = renderBox({ min: 2 });
    type("a");
    type("a ");
    expect(asked).toEqual([]);
    expect(box).toHaveValue("a ");
    type("a b");
    expect(asked).toEqual(["a b"]);
  });

  it("takes the search back when what is left is too short, and leaves that in the box", () => {
    const { type, asked, box } = renderBox({ min: 2 }, "ab");
    type("a");
    expect(asked).toEqual([""]);
    expect(box).toHaveValue("a");
    type("");
    expect(asked).toEqual([""]);
  });

  it("empties the box when the page clears the search", () => {
    const { type, box, setFromThePage } = renderBox({ min: 2 });
    type("ab");
    setFromThePage("");
    expect(box).toHaveValue("");
  });
});
