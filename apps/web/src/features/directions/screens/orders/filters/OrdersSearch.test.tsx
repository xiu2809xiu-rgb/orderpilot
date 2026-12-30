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
import { loadNamespaces } from "../ordersTestKit";
import { OrdersSearch } from "./OrdersSearch";

const asked = vi.fn();

/** The search over an address of its own, as the workspace holds it. */
function Held() {
  const [value, setValue] = useState("");
  return (
    <>
      <OrdersSearch
        value={value}
        // The setter keeps its identity, as the workspace's change does.
        onChange={change(setValue)}
      />
      <button
        type="button"
        onClick={() => {
          setValue("");
        }}
      >
        Clear
      </button>
    </>
  );
}

const changes = new WeakMap<object, (patch: { search?: string }) => void>();
/** One function for one setter, however often the page is drawn. */
function change(setValue: (value: string) => void) {
  const known = changes.get(setValue);
  if (known) return known;
  const next = ({ search = "" }: { search?: string }) => {
    asked(search);
    setValue(search);
  };
  changes.set(setValue, next);
  return next;
}

const field = () => screen.getByRole("searchbox", { name: "Search" });
const type = (value: string) =>
  fireEvent.change(field(), { target: { value } });
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeAll(loadNamespaces);

beforeEach(() => {
  asked.mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the search of the Orders list", () => {
  it("shows each letter at once, and asks the list once, a moment after the last", () => {
    render(<Held />);
    type("g");
    wait(200);
    type("ga");
    wait(200);
    type("gam");
    expect(field()).toHaveValue("gam");
    expect(asked).not.toHaveBeenCalled();
    wait(250);
    expect(asked.mock.calls).toEqual([["gam"]]);
  });

  it("shows what something else has set in place of what was typed, and does not ask for it again", () => {
    render(<Held />);
    type("gamma");
    wait(250);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(field()).toHaveValue("");
    wait(1_000);
    expect(asked.mock.calls).toEqual([["gamma"]]);
  });

  it("keeps what is typed while the list still follows the letters before it", () => {
    const { rerender } = render(<OrdersSearch value="" onChange={asked} />);
    type("ga");
    wait(250);
    expect(asked.mock.calls).toEqual([[{ search: "ga" }]]);
    type("gam");
    // The address only now has the first two letters.
    rerender(<OrdersSearch value="ga" onChange={asked} />);
    expect(field()).toHaveValue("gam");
    wait(250);
    expect(asked).toHaveBeenLastCalledWith({ search: "gam" });
  });

  it("has its name for a screen reader only: the magnifier and the hint say it to the eye", () => {
    render(<Held />);
    expect(screen.getByText("Search")).toHaveClass("sr-only");
    expect(field()).toHaveAttribute("placeholder", "Order, PO, customer");
    expect(field()).toHaveAttribute("aria-keyshortcuts", "/");
  });
});
