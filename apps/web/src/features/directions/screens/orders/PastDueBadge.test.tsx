import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { loadNamespaces } from "./ordersTestKit";
import { PastDueBadge } from "./PastDueBadge";

beforeAll(loadNamespaces);

describe("the past-due badge beside the title", () => {
  it("draws nothing while the count is zero or not known yet", () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <PastDueBadge count={0} pressed={false} onToggle={onToggle} />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    rerender(
      <PastDueBadge count={undefined} pressed={false} onToggle={onToggle} />,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says how many are past due, names its action for a screen reader, and a click asks for it", async () => {
    const onToggle = vi.fn();
    render(<PastDueBadge count={21} pressed={false} onToggle={onToggle} />);
    const button = screen.getByRole("button", {
      name: "Show the 21 past due orders",
    });
    expect(button).toBeVisible();
    expect(button).toHaveTextContent("21 past due");
    expect(button).toHaveAttribute("aria-pressed", "false");
    await userEvent.setup().click(button);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("says that they are samples when only samples are late, and counts the stored orders alone otherwise (#703)", () => {
    const { rerender } = render(
      <PastDueBadge
        count={0}
        samples={37}
        pressed={false}
        onToggle={vi.fn()}
      />,
    );
    const samples = screen.getByRole("button", {
      name: "Show the 37 samples past due",
    });
    // The name holds the words on the button, as it does for the orders: a
    // person who speaks to the page says what they see.
    expect(samples).toHaveTextContent("37 samples past due");
    rerender(
      <PastDueBadge
        count={1}
        samples={37}
        pressed={false}
        onToggle={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Show the 1 past due order" }),
    ).toHaveTextContent("1 past due");
  });

  it("reads as pressed once its own filter is the one in force, from wherever it was set", () => {
    render(<PastDueBadge count={21} pressed onToggle={vi.fn()} />);
    expect(
      screen.getByRole("button", { name: "Show the 21 past due orders" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});
