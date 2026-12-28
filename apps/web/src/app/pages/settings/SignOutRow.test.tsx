import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { registerDirtyForm } from "@/lib/dirty-forms";
import { loadSettingsWords, renderSettings } from "./settingsTestKit";
import { SignOutRow } from "./SignOutRow";

const logout = vi.fn<() => Promise<void>>();
vi.mock("@/lib/api/auth", () => ({ logout: () => logout() }));

beforeAll(loadSettingsWords);

beforeEach(() => {
  logout.mockReset();
  logout.mockResolvedValue(undefined);
});

/** The row, in the list its card puts it in. */
const renderRow = () =>
  renderSettings(
    <ul>
      <SignOutRow />
    </ul>,
  );

describe("Sign out on the Account section", () => {
  it("keeps its name and its icon, and is described by the row's line", () => {
    renderRow();
    const button = screen.getByRole("button", { name: "Sign out" });
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(button).toHaveAccessibleDescription(
      "Signing out deletes the unsaved drafts on it.",
    );
    expect(screen.getByText("This device")).toBeInTheDocument();
  });

  it("uses the destructive border and words, not the destructive fill", () => {
    renderRow();
    const button = screen.getByRole("button", { name: "Sign out" });
    expect(button).toHaveAttribute("data-variant", "outline");
    expect(button).toHaveClass("border-destructive", "text-destructive");
    expect(button).toHaveClass("dark:border-destructive", "dark:bg-background");
    expect(button).not.toHaveClass("dark:bg-input/30");
    expect(button).not.toHaveClass("bg-destructive");
  });

  it("asks first, with the same dialog, when a form holds unsaved changes", async () => {
    const unregister = registerDirtyForm(() => true);
    renderRow();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(logout).not.toHaveBeenCalled();
    unregister();
  });

  it("is off while the sign-out is on its way, so that it is asked for once", async () => {
    let answer: () => void = () => undefined;
    logout.mockReturnValue(
      new Promise<void>((resolve) => {
        answer = resolve;
      }),
    );
    renderRow();
    const button = screen.getByRole("button", { name: "Sign out" });
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-busy", "true");
    await userEvent.click(button);
    expect(logout).toHaveBeenCalledTimes(1);
    answer();
    await waitFor(() => {
      expect(button).not.toHaveAttribute("aria-busy");
    });
  });

  it("signs out at once when nothing is unsaved", async () => {
    renderRow();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => {
      expect(logout).toHaveBeenCalledTimes(1);
    });
  });
});
