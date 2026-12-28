import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select";
import { Tabs, TabsList, TabsTrigger } from "./tabs";

// jsdom draws no ring, so this reads what a press asks the browser for. The
// ring itself is looked at in a browser: on tabs in apps/e2e/tests/
// orders-panels.spec.ts, on the rows of a menu in menus.spec.ts.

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

describe("a press on the button of", () => {
  it.each([
    [
      "a select",
      "listbox",
      <Select key="select">
        <SelectTrigger aria-label="Brand" data-testid="button">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="dell">Dell</SelectItem>
        </SelectContent>
      </Select>,
    ],
    [
      "a menu",
      "menu",
      <DropdownMenu key="menu">
        <DropdownMenuTrigger data-testid="button">More</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Print</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    ],
  ])(
    "%s asks for no ring before a row takes the keyboard's place",
    async (_, role, parts) => {
      render(parts);
      const button = screen.getByTestId("button");
      const focus = vi.spyOn(HTMLElement.prototype, "focus");
      await userEvent.click(button);
      const list = await screen.findByRole(role);
      // Found by the button: a list of the test before may still give the place back.
      const pressed = focus.mock.contexts.indexOf(button);
      expect(focus.mock.calls[pressed]).toEqual([{ focusVisible: false }]);
      const inside = focus.mock.contexts.findIndex((element) =>
        list.contains(element as Node),
      );
      expect(inside).toBeGreaterThan(pressed);
    },
  );
});
