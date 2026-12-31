import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DayNightSwitch } from "./DayNightSwitch";

describe("DayNightSwitch", () => {
  it("is a switch with a name, on by day and off by night", () => {
    const { rerender } = render(<DayNightSwitch checked label="Light theme" />);
    const knob = screen.getByRole("switch", { name: "Light theme" });
    expect(knob).toHaveAttribute("aria-checked", "true");
    expect(knob).toHaveAttribute("type", "button");
    rerender(<DayNightSwitch checked={false} label="Light theme" />);
    expect(knob).toHaveAttribute("aria-checked", "false");
  });

  it("keeps its picture from a screen reader and out of the tab order", () => {
    render(<DayNightSwitch checked label="Light theme" className="mine" />);
    const knob = screen.getByRole("switch");
    expect(knob).toHaveClass("dn-switch", "mine");
    const picture = knob.querySelector("svg");
    expect(picture).toHaveAttribute("aria-hidden", "true");
    expect(picture).toHaveAttribute("focusable", "false");
  });

  it.each([
    [true, false],
    [false, true],
  ])(
    "reports the other side once for a click while it is %s",
    async (checked, next) => {
      const onChange = vi.fn();
      render(
        <DayNightSwitch
          checked={checked}
          label="Light theme"
          onCheckedChange={onChange}
        />,
      );
      await userEvent.setup().click(screen.getByRole("switch"));
      expect(onChange.mock.calls).toEqual([[next]]);
    },
  );

  it.each(["{Enter}", " "])(
    "reports the other side once for the key %j",
    async (key) => {
      const onChange = vi.fn();
      render(
        <DayNightSwitch
          checked
          label="Light theme"
          onCheckedChange={onChange}
        />,
      );
      const user = userEvent.setup();
      await user.tab();
      expect(screen.getByRole("switch")).toHaveFocus();
      await user.keyboard(key);
      expect(onChange.mock.calls).toEqual([[false]]);
    },
  );

  it("shows only what it is given, also after a click", async () => {
    render(
      <DayNightSwitch checked label="Light theme" onCheckedChange={vi.fn()} />,
    );
    const knob = screen.getByRole("switch");
    await userEvent.setup().click(knob);
    expect(knob).toHaveAttribute("aria-checked", "true");
  });

  it("asks the newest handler", async () => {
    const older = vi.fn();
    const newer = vi.fn();
    const { rerender } = render(
      <DayNightSwitch checked label="Light theme" onCheckedChange={older} />,
    );
    rerender(
      <DayNightSwitch checked label="Light theme" onCheckedChange={newer} />,
    );
    await userEvent.setup().click(screen.getByRole("switch"));
    expect(older).not.toHaveBeenCalled();
    expect(newer).toHaveBeenCalledOnce();
  });

  it("reports nothing when the change comes from outside", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <DayNightSwitch checked label="Light theme" onCheckedChange={onChange} />,
    );
    rerender(
      <DayNightSwitch
        checked={false}
        label="Light theme"
        onCheckedChange={onChange}
      />,
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it("works with nobody listening", async () => {
    render(<DayNightSwitch checked label="Light theme" />);
    await userEvent.setup().click(screen.getByRole("switch"));
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "true");
  });
});
