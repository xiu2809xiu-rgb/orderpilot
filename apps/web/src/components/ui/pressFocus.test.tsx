import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Tabs, TabsList, TabsTrigger } from "./tabs";

// jsdom draws no ring, so this reads what a press asks the browser for. The
// ring itself is looked at in a browser (apps/e2e/tests/orders-panels.spec.ts).

function press(init: MouseEventInit) {
  render(
    <Tabs defaultValue="first">
      <TabsList aria-label="Two">
        <TabsTrigger value="first">First</TabsTrigger>
        <TabsTrigger value="second">Second</TabsTrigger>
      </TabsList>
    </Tabs>,
  );
  const tab = screen.getByRole("tab", { name: "Second" });
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  fireEvent.mouseDown(tab, init);
  return { tab, focus };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a press on a tab", () => {
  it("asks for no ring before anything else takes the keyboard's place there", () => {
    const { tab, focus } = press({ button: 0 });
    expect(focus.mock.calls[0]).toEqual([{ focusVisible: false }]);
    expect(focus.mock.contexts[0]).toBe(tab);
    expect(tab).toHaveFocus();
    expect(tab).toHaveAttribute("aria-selected", "true");
  });

  it.each([
    ["the right button", { button: 2 }],
    ["Ctrl held, which is the right button on a Mac", { ctrlKey: true }],
  ])("with %s leaves the tabs as they are", (_, init) => {
    const { tab, focus } = press(init);
    expect(focus).not.toHaveBeenCalled();
    expect(tab).toHaveAttribute("aria-selected", "false");
  });
});
