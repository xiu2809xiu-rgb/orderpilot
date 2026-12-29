import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { must } from "@/test/must";
import { SettingList, SettingRow } from "./SettingRow";

const row = (waiting?: boolean | "short") => (
  <SettingList>
    <SettingRow
      label="Two-step verification"
      waiting={waiting}
      description={waiting ? undefined : "Asks for a code when you sign in."}
      control={({ descriptionId }) => (
        <button type="button" aria-describedby={descriptionId}>
          Turn on
        </button>
      )}
    />
  </SettingList>
);
const block = () =>
  screen.getByRole("listitem").querySelector('[data-slot="skeleton"]');

describe("a settings row whose line is on its way", () => {
  it("says its name at once, and has a block for the line", () => {
    const { rerender } = render(row(true));
    expect(screen.getByText("Two-step verification")).toBeVisible();
    expect(must(block())).toHaveAttribute("aria-hidden", "true");
    // A block says nothing, so nothing describes the control yet.
    expect(screen.getByRole("button")).not.toHaveAccessibleDescription();
    rerender(row());
    expect(block()).toBeNull();
    expect(screen.getByRole("button")).toHaveAccessibleDescription(
      "Asks for a code when you sign in.",
    );
  });

  it("leaves two lines for it on a phone, and one for a short one", () => {
    const { rerender } = render(row(true));
    expect(must(block())).toHaveClass("h-5", "max-sm:h-10");
    rerender(row("short"));
    expect(must(block())).toHaveClass("h-5");
    expect(must(block())).not.toHaveClass("max-sm:h-10");
  });
});
