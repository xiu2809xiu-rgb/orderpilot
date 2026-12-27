import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Button } from "@/components/ui/button";
import { SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { SideSheet } from "./SideSheet";

function Panel({
  described = false,
  regionKey,
}: {
  described?: boolean;
  regionKey?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <SideSheet
      open={open}
      onOpenChange={setOpen}
      trigger={<Button>Open it</Button>}
      described={described}
      region="What it holds"
      regionKey={regionKey}
      head={<SheetTitle>A panel</SheetTitle>}
      foot={<Button>Do it</Button>}
    >
      {described ? <SheetDescription>What it is for</SheetDescription> : null}
      <p>Its words</p>
    </SideSheet>
  );
}

describe("the panel beside the page", () => {
  it("takes the keyboard's place itself, so no button in it is marked before a key is pressed", async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await user.click(screen.getByRole("button", { name: "Open it" }));
    const panel = screen.getByRole("dialog", { name: "A panel" });
    expect(panel).toHaveFocus();
    // The first press of Tab goes to its first button, which closes it.
    await user.tab();
    expect(within(panel).getByRole("button", { name: "Close" })).toHaveFocus();
  });

  it.each([
    [
      "Escape",
      (user: ReturnType<typeof userEvent.setup>) => user.keyboard("{Escape}"),
    ],
    [
      "the cross",
      (user: ReturnType<typeof userEvent.setup>) =>
        user.click(screen.getByRole("button", { name: "Close" })),
    ],
  ])(
    "closes with %s and gives the keyboard's place back to its button",
    async (_name, close) => {
      const user = userEvent.setup();
      render(<Panel />);
      const trigger = screen.getByRole("button", { name: "Open it" });
      await user.click(trigger);
      await close(user);
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
      });
      expect(trigger).toHaveFocus();
    },
  );

  it("has a description only when what it holds has one", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Panel described />);
    await user.click(screen.getByRole("button", { name: "Open it" }));
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
      "What it is for",
    );
    unmount();
    render(<Panel />);
    await user.click(screen.getByRole("button", { name: "Open it" }));
    // An attribute that names nothing would send a screen reader looking.
    expect(screen.getByRole("dialog")).not.toHaveAttribute("aria-describedby");
  });

  it("starts at the top of what scrolls when it shows another thing", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Panel regionKey="one" />);
    await user.click(screen.getByRole("button", { name: "Open it" }));
    const region = () => screen.getByRole("region", { name: "What it holds" });
    const first = region();
    rerender(<Panel regionKey="one" />);
    expect(region()).toBe(first);
    rerender(<Panel regionKey="two" />);
    expect(region()).not.toBe(first);
  });
});
