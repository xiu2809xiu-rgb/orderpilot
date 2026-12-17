import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { describe, expect, it } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useRestoreFocus } from "./useRestoreFocus";

/** A dialog whose first focusable control is not the safe one, so the hook has to move focus. */
function Harness() {
  const safe = useRef<HTMLButtonElement>(null);
  const focus = useRestoreFocus(() => safe.current);
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={focus.onOpenAutoFocus}
        onCloseAutoFocus={focus.onCloseAutoFocus}
      >
        <DialogTitle>Question</DialogTitle>
        <DialogDescription>Body</DialogDescription>
        <button type="button">Dangerous</button>
        <button type="button" ref={safe}>
          Safe
        </button>
      </DialogContent>
    </Dialog>
  );
}

describe("useRestoreFocus", () => {
  it("moves focus to the safe control even when another comes first", async () => {
    render(<Harness />);
    await screen.findByRole("dialog");
    expect(screen.getByRole("button", { name: "Safe" })).toHaveFocus();
    await userEvent.setup().keyboard("{Escape}");
  });
});
