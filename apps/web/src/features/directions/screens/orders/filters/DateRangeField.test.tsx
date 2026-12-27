import { fireEvent, render, screen } from "@testing-library/react";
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
import { DateRangeField } from "./DateRangeField";

const asked = vi.fn();
const scrolled = vi.fn();

interface Range {
  from: string | null;
  to: string | null;
}

/** The two dates over an address of their own, as the workspace holds them. */
function Held({ from = null, to = null }: Partial<Range>) {
  const [range, setRange] = useState<Range>({ from, to });
  return (
    <DateRangeField
      from={range.from}
      to={range.to}
      onChange={(patch) => {
        asked(patch);
        setRange((now) => ({ ...now, ...patch }));
      }}
    />
  );
}

const from = () => screen.getByLabelText("From");
const to = () => screen.getByLabelText("To");

beforeAll(loadNamespaces);

beforeEach(() => {
  asked.mockClear();
  scrolled.mockClear();
  // jsdom has no scrollIntoView of its own, so nothing has to be put back.
  HTMLElement.prototype.scrollIntoView = scrolled;
});

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

describe("the order dates in the Filters panel", () => {
  it.each([
    ["2026-11-10", "2026-11-10", "1 day in range"],
    ["2026-11-01", "2026-11-10", "10 days in range"],
    // Over the end of a year, and a leap day.
    ["2027-12-31", "2028-03-01", "62 days in range"],
  ])("say how many days %s to %s span, both ends counted", (a, b, words) => {
    render(<Held from={a} to={b} />);
    expect(screen.getByText(words)).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(scrolled).not.toHaveBeenCalled();
  });

  it.each([
    ["2026-11-10", null],
    [null, "2026-11-10"],
    [null, null],
  ])("count no days while a date is open (%s to %s)", (a, b) => {
    render(<Held from={a} to={b} />);
    expect(screen.queryByText(/in range/)).toBeNull();
  });

  it("hold each date to the other in the picker", () => {
    render(<Held from="2026-11-01" to="2026-11-10" />);
    expect(from()).toHaveAttribute("max", "2026-11-10");
    expect(from()).not.toHaveAttribute("min");
    expect(to()).toHaveAttribute("min", "2026-11-01");
    expect(to()).not.toHaveAttribute("max");
  });

  it("ask for no date when a field is emptied", () => {
    render(<Held from="2026-11-01" to="2026-11-10" />);
    fireEvent.change(from(), { target: { value: "" } });
    expect(asked.mock.calls).toEqual([[{ from: null }]]);
    expect(from()).toHaveValue("");
  });

  it("bring their message into view when they are typed in the wrong order, and once only", () => {
    render(<Held from="2026-11-10" />);
    fireEvent.change(to(), { target: { value: "2026-11-01" } });
    const message = screen.getByRole("alert");
    expect(message).toHaveTextContent(/^From is after To\./);
    expect(scrolled.mock.calls).toEqual([[{ block: "nearest" }]]);
    expect(scrolled.mock.contexts).toEqual([message]);
    // Another date that is still wrong leaves the page where the person has it.
    fireEvent.change(to(), { target: { value: "2026-11-02" } });
    expect(scrolled).toHaveBeenCalledTimes(1);
    fireEvent.change(to(), { target: { value: "2026-11-12" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(scrolled).toHaveBeenCalledTimes(1);
  });
});
