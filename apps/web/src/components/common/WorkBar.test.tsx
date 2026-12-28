import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { WorkBar } from "./WorkBar";

beforeAll(async () => {
  await i18n.loadNamespaces("components");
});

const bar = () => screen.getByRole("progressbar", { name: "Reading po.pdf" });

describe("WorkBar", () => {
  it("says what is being done and which step it is, and fills only what is done", () => {
    render(
      <WorkBar
        label="Reading po.pdf"
        now="Reading the text"
        done={1}
        steps={4}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Reading the text");
    expect(screen.getByText("Step 2 of 4")).toBeVisible();
    expect(bar()).toHaveAttribute("aria-valuenow", "25");
    expect(bar()).toHaveAttribute(
      "aria-valuetext",
      "Step 2 of 4, Reading the text",
    );
  });

  it("shows a finer count in the place of the step, says both, and adds the share of the step under way", () => {
    render(
      <WorkBar
        label="Reading po.pdf"
        now="Reading the pages"
        done={1}
        steps={4}
        share={0.5}
        count="Page 3 of 4"
      />,
    );
    expect(screen.getByText("Page 3 of 4")).toBeVisible();
    expect(screen.queryByText("Step 2 of 4")).toBeNull();
    // One and a half of four.
    expect(bar()).toHaveAttribute("aria-valuenow", "38");
    expect(bar()).toHaveAttribute(
      "aria-valuetext",
      "Step 2 of 4, Reading the pages, Page 3 of 4",
    );
  });

  it("is three quarters full with one of four steps to go", () => {
    render(<WorkBar label="Reading po.pdf" now="Last" done={3} steps={4} />);
    expect(screen.getByText("Step 4 of 4")).toBeVisible();
    expect(bar()).toHaveAttribute("aria-valuenow", "75");
  });

  it("does not count past its last step", () => {
    render(<WorkBar label="Reading po.pdf" now="Done" done={3} steps={3} />);
    expect(screen.getByText("Step 3 of 3")).toBeVisible();
    expect(bar()).toHaveAttribute("aria-valuenow", "100");
  });

  it("has a light in the part under way, and none while it waits", () => {
    const work = { label: "Reading po.pdf", now: "Reading", done: 1, steps: 3 };
    const lit = () =>
      [...bar().children].map((part) => part.hasAttribute("data-running"));
    const { rerender } = render(<WorkBar {...work} />);
    expect(lit()).toEqual([false, true, false]);
    rerender(<WorkBar {...work} running={false} />);
    expect(lit()).toEqual([false, false, false]);
  });

  it("has no accessibility violations", async () => {
    const { container } = render(
      <WorkBar
        label="Reading po.pdf"
        now="Sending your file"
        done={0}
        steps={4}
        share={0.4}
        count="3.2 MB of 8.1 MB"
      />,
    );
    expect(await axeViolations(container)).toEqual([]);
  });
});
