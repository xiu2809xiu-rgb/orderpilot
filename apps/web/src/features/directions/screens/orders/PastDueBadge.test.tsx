import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { loadNamespaces } from "./ordersTestKit";
import { PastDueBadge } from "./PastDueBadge";

beforeAll(loadNamespaces);

describe("the past-due badge beside the title", () => {
  it("draws nothing while the count is zero or not known yet", () => {
    const onFilter = vi.fn();
    const { rerender } = render(<PastDueBadge count={0} onFilter={onFilter} />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<PastDueBadge count={undefined} onFilter={onFilter} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says how many are past due, and a click asks for the Past due filter", async () => {
    const onFilter = vi.fn();
    render(<PastDueBadge count={21} onFilter={onFilter} />);
    const button = screen.getByRole("button", { name: "21 past due" });
    expect(button).toBeVisible();
    await userEvent.setup().click(button);
    expect(onFilter).toHaveBeenCalledOnce();
  });
});
