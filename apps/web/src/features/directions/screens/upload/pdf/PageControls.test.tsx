import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { loadPageViewWords } from "./pageViewHarness";
import { PageControls } from "./PageControls";

loadPageViewWords();

function Stateful({ total, start = 1 }: { total: number; start?: number }) {
  const [page, setPage] = useState(start);
  return <PageControls page={page} total={total} onPage={setPage} />;
}

const next = () => screen.getByRole("button", { name: "Next page" });
const previous = () => screen.getByRole("button", { name: "Previous page" });

describe("moving through the pages", () => {
  it("says which page it is on, as a polite status", () => {
    render(<Stateful total={3} />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Page 1 of 3");
  });

  it("says nothing by itself when what turned the page has said so", () => {
    const view = render(
      <PageControls page={2} total={3} onPage={() => undefined} />,
    );
    expect(screen.getByRole("status")).not.toHaveAttribute("aria-live");
    view.rerender(
      <PageControls page={3} total={3} onPage={() => undefined} quiet />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Page 3 of 3");
    expect(screen.getByRole("status")).toHaveAttribute("aria-live", "off");
  });

  it("works from the keyboard, and the status follows", async () => {
    const user = userEvent.setup();
    render(<Stateful total={3} />);
    await user.tab();
    expect(previous()).toHaveFocus();
    await user.tab();
    expect(next()).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent("Page 2 of 3");
    await user.keyboard(" ");
    expect(screen.getByRole("status")).toHaveTextContent("Page 3 of 3");
    expect(next()).toHaveFocus();
  });

  it("goes back a page at a time as well", async () => {
    const user = userEvent.setup();
    render(<Stateful total={4} start={4} />);
    await user.click(previous());
    expect(screen.getByRole("status")).toHaveTextContent("Page 3 of 4");
    await user.keyboard("{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent("Page 2 of 4");
    expect(previous()).toHaveFocus();
  });

  it("holds aria-disabled at both ends, does nothing there, and never loses focus", async () => {
    const user = userEvent.setup();
    render(<Stateful total={2} />);
    expect(previous()).toHaveAttribute("aria-disabled", "true");
    expect(next()).toHaveAttribute("aria-disabled", "false");
    expect(previous()).not.toBeDisabled();
    await user.click(previous());
    expect(screen.getByRole("status")).toHaveTextContent("Page 1 of 2");
    await user.click(next());
    expect(next()).toHaveAttribute("aria-disabled", "true");
    expect(next()).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent("Page 2 of 2");
    expect(next()).toHaveFocus();
    expect(previous()).toHaveAttribute("aria-disabled", "false");
  });

  it("has no buttons for a document of one page", () => {
    render(<Stateful total={1} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Page 1 of 1");
  });

  it("has no accessibility violations", async () => {
    const { container } = render(<Stateful total={3} />);
    expect(await axeViolations(container)).toEqual([]);
  });
});
