import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProgressBar } from "./ProgressBar";

function bar() {
  return screen.getByRole("progressbar", { name: "Progress for report.pdf" });
}

function fill(): HTMLElement {
  const found = bar().querySelector<HTMLElement>('[data-slot="progress-fill"]');
  if (!found) throw new Error("no fill");
  return found;
}

describe("ProgressBar", () => {
  it("is a progressbar with a name and a 0 to 100 range", () => {
    render(<ProgressBar value={40} label="Progress for report.pdf" />);
    expect(bar()).toHaveAttribute("aria-valuemin", "0");
    expect(bar()).toHaveAttribute("aria-valuemax", "100");
  });

  it("follows the value it is given, in the number and in the fill", () => {
    const { rerender } = render(
      <ProgressBar value={0} label="Progress for report.pdf" />,
    );
    expect(bar()).toHaveAttribute("aria-valuenow", "0");
    expect(fill().style.width).toBe("0%");
    for (const value of [12, 40, 73, 100]) {
      rerender(<ProgressBar value={value} label="Progress for report.pdf" />);
      expect(bar()).toHaveAttribute("aria-valuenow", String(value));
      expect(fill().style.width).toBe(`${String(value)}%`);
    }
  });

  it("rounds to a whole percent", () => {
    render(<ProgressBar value={33.6} label="Progress for report.pdf" />);
    expect(bar()).toHaveAttribute("aria-valuenow", "34");
  });

  it("holds the value between 0 and 100", () => {
    const { rerender } = render(
      <ProgressBar value={-20} label="Progress for report.pdf" />,
    );
    expect(bar()).toHaveAttribute("aria-valuenow", "0");
    expect(fill().style.width).toBe("0%");
    rerender(<ProgressBar value={250} label="Progress for report.pdf" />);
    expect(bar()).toHaveAttribute("aria-valuenow", "100");
    expect(fill().style.width).toBe("100%");
  });

  it("counts a value that is not a number as 0", () => {
    render(<ProgressBar value={Number.NaN} label="Progress for report.pdf" />);
    expect(bar()).toHaveAttribute("aria-valuenow", "0");
    expect(fill().style.width).toBe("0%");
  });

  it("never goes backwards: a smaller late reading leaves the fill where it was", () => {
    const { rerender } = render(
      <ProgressBar value={60} label="Progress for report.pdf" />,
    );
    rerender(<ProgressBar value={35} label="Progress for report.pdf" />);
    expect(bar()).toHaveAttribute("aria-valuenow", "60");
    expect(fill().style.width).toBe("60%");
    rerender(<ProgressBar value={80} label="Progress for report.pdf" />);
    expect(bar()).toHaveAttribute("aria-valuenow", "80");
  });

  it("has a part for each step: the ones that are done are full, and the next is as full as its step", () => {
    const widths = () =>
      [
        ...bar().querySelectorAll<HTMLElement>('[data-slot="progress-fill"]'),
      ].map((one) => one.style.width);
    const { rerender } = render(
      <ProgressBar value={0} label="Progress for report.pdf" parts={4} />,
    );
    expect(widths()).toEqual(["0%", "0%", "0%", "0%"]);
    rerender(
      <ProgressBar value={37.5} label="Progress for report.pdf" parts={4} />,
    );
    expect(widths()).toEqual(["100%", "50%", "0%", "0%"]);
    rerender(
      <ProgressBar value={100} label="Progress for report.pdf" parts={4} />,
    );
    expect(widths()).toEqual(["100%", "100%", "100%", "100%"]);
  });

  it("lights only the part under way, only while it runs, and none once it is full", () => {
    const lit = () =>
      [...bar().children].map((part) => part.hasAttribute("data-running"));
    const at = (value: number, running: boolean) => (
      <ProgressBar
        value={value}
        label="Progress for report.pdf"
        parts={2}
        running={running}
      />
    );
    const { rerender } = render(at(0, true));
    expect(lit()).toEqual([true, false]);
    rerender(at(50, true));
    expect(lit()).toEqual([false, true]);
    rerender(at(75, false));
    expect(lit()).toEqual([false, false]);
    rerender(at(100, true));
    expect(lit()).toEqual([false, false]);
  });

  it("has no light unless it is told that something is under way", () => {
    render(<ProgressBar value={40} label="Progress for report.pdf" />);
    expect(bar().children[0]).not.toHaveAttribute("data-running");
  });

  it.each([3, 6, 7])(
    "is at the start of the next part after one of %i, and not just before it",
    (parts) => {
      render(
        <ProgressBar
          value={(1 / parts) * 100}
          label="Progress for report.pdf"
          parts={parts}
          running
        />,
      );
      expect(fill().style.width).toBe("100%");
      expect(bar().children[0]).not.toHaveAttribute("data-running");
      expect(bar().children[1]).toHaveAttribute("data-running");
    },
  );

  it("says words in the place of the percent when it is given some", () => {
    render(
      <ProgressBar
        value={25}
        label="Progress for report.pdf"
        valueText="Step 2 of 4"
      />,
    );
    expect(bar()).toHaveAttribute("aria-valuetext", "Step 2 of 4");
  });
});
