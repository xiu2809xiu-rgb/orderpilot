import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DayNightSwitch } from "./DayNightSwitch";
import {
  DAY_X,
  LEFT,
  NIGHT_X,
  clickAt,
  drag,
  heldAt,
  point,
  renderSwitch,
} from "./dayNightTestKit";
import { WAIT_MS } from "./useKnobDrag";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a press on the day-night switch", () => {
  it("switches once when the pointer trembles by a few pixels", () => {
    const { knob, onChange } = renderSwitch();
    point(knob, "pointerdown", DAY_X, 1000);
    point(knob, "pointermove", DAY_X - 3, 1020);
    expect(heldAt(knob)).toBe("");
    expect(knob).not.toHaveAttribute("data-held");
    point(knob, "pointerup", DAY_X - 3, 1040);
    clickAt(knob, 1040);
    expect(onChange.mock.calls).toEqual([[false]]);
    expect(heldAt(knob)).toBe("");
  });

  // As on any button. A few pixels to a side are no drag yet.
  it.each([
    ["to the left", LEFT + 1, LEFT - 2, 18],
    ["to the right", LEFT + 68, LEFT + 71, 18],
    ["upwards", DAY_X, DAY_X, -1],
    ["downwards", DAY_X, DAY_X, 37],
  ])(
    "is taken back when the pointer slides off %s before it lets go",
    (_way, from, to, y) => {
      const { knob, onChange } = renderSwitch();
      point(knob, "pointerdown", from, 1000);
      point(knob, "pointermove", to, 1050, { y });
      point(knob, "pointerup", to, 1100, { y });
      clickAt(knob, 1100);
      expect(onChange).not.toHaveBeenCalled();
      // The next press is one of its own.
      point(knob, "pointerdown", DAY_X, 1500);
      point(knob, "pointerup", DAY_X, 1550);
      clickAt(knob, 1550);
      expect(onChange.mock.calls).toEqual([[false]]);
    },
  );

  it("counts when it comes right after a drag, however quickly", () => {
    const { knob, onChange } = renderSwitch();
    point(knob, "pointerdown", DAY_X, 1000);
    point(knob, "pointermove", DAY_X - 10, 1100);
    // A browser that sends no click after this drag, and a press 20 ms later.
    point(knob, "pointerup", DAY_X - 10, 1200);
    point(knob, "pointerdown", DAY_X, 1220);
    point(knob, "pointerup", DAY_X, 1240);
    clickAt(knob, 1240);
    expect(onChange.mock.calls).toEqual([[false]]);
  });

  it("counts a key that is pressed right after a drag", () => {
    const { knob, onChange } = renderSwitch();
    point(knob, "pointerdown", DAY_X, 1000);
    point(knob, "pointermove", DAY_X - 10, 1100);
    point(knob, "pointerup", DAY_X - 10, 1200);
    clickAt(knob, 1201, 0);
    expect(onChange.mock.calls).toEqual([[false]]);
  });
});

describe("a drag of the day-night switch", () => {
  it.each([
    ["from day to night", true, [DAY_X, DAY_X - 15, NIGHT_X] as const],
    ["from night to day", false, [NIGHT_X, NIGHT_X + 15, DAY_X] as const],
  ])(
    "switches once %s, and the browser's click is no second switch",
    (_way, checked, way) => {
      const { knob, onChange } = renderSwitch({ checked });
      drag(knob, ...way);
      expect(onChange.mock.calls).toEqual([[!checked]]);
      expect(knob).toHaveAttribute("aria-checked", String(!checked));
      // The new side is what the page says now, and no longer what the drag held.
      expect(heldAt(knob)).toBe("");
      expect(knob).not.toHaveAttribute("data-held");
    },
  );

  it("goes back and reports nothing when it ends before half way", () => {
    const { knob, onChange } = renderSwitch();
    drag(knob, DAY_X, DAY_X - 10);
    expect(onChange).not.toHaveBeenCalled();
    expect(knob).toHaveAttribute("aria-checked", "true");
    expect(heldAt(knob)).toBe("");
    expect(knob).not.toHaveAttribute("data-held");
  });

  it("shows the knob where the pointer is, and glides only when it is let go", () => {
    const { knob } = renderSwitch();
    point(knob, "pointerdown", DAY_X, 1000);
    expect(knob).not.toHaveAttribute("data-held");
    // Four pixels to come loose, and then half of the 33 pixels.
    point(knob, "pointermove", DAY_X - 20.5, 1100);
    expect(Number(heldAt(knob))).toBeCloseTo(0.5);
    expect(knob).toHaveAttribute("data-held");
  });

  it("takes the release's own place when no move came before it", () => {
    const { knob, onChange } = renderSwitch();
    point(knob, "pointerdown", DAY_X, 1000);
    point(knob, "pointerup", NIGHT_X, 1400);
    // The drop says so by itself, and the click after it adds nothing.
    expect(onChange.mock.calls).toEqual([[false]]);
    clickAt(knob, 1400);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("catches the knob in the middle of its glide", () => {
    const { knob } = renderSwitch();
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      getPropertyValue: (name: string) => (name === "--dn-day" ? "0.4" : ""),
    } as CSSStyleDeclaration);
    point(knob, "pointerdown", LEFT + 31, 1000);
    point(knob, "pointermove", LEFT + 37, 1100);
    expect(Number(heldAt(knob))).toBeCloseTo(0.4 + 2 / 33);
  });

  it("goes on hearing a pointer that has left the switch", () => {
    const { knob } = renderSwitch();
    const capture = vi.fn();
    knob.setPointerCapture = capture;
    point(knob, "pointerdown", DAY_X, 1000, { pointerId: 7 });
    expect(capture.mock.calls).toEqual([[7]]);
  });

  it.each(["pointercancel", "lostpointercapture"] as const)(
    "goes back and reports nothing after a %s",
    (kind) => {
      const { knob, onChange } = renderSwitch();
      point(knob, "pointerdown", DAY_X, 1000);
      point(knob, "pointermove", NIGHT_X, 1100);
      point(knob, kind, NIGHT_X, 1200);
      expect(heldAt(knob)).toBe("");
      expect(knob).not.toHaveAttribute("data-held");
      // What the pointer does from here on is nobody's drag.
      point(knob, "pointermove", NIGHT_X, 1300);
      point(knob, "pointerup", NIGHT_X, 1400);
      expect(heldAt(knob)).toBe("");
      expect(onChange).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["another button", { button: 2 }],
    ["a second finger", { isPrimary: false }],
  ])("does not begin with %s", (_what, pointer) => {
    const { knob, onChange } = renderSwitch();
    point(knob, "pointerdown", DAY_X, 1000, pointer);
    point(knob, "pointermove", NIGHT_X, 1100, pointer);
    point(knob, "pointerup", NIGHT_X, 1200, pointer);
    expect(heldAt(knob)).toBe("");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("is not moved or ended by another pointer", () => {
    const { knob, onChange } = renderSwitch();
    point(knob, "pointerdown", DAY_X, 1000);
    point(knob, "pointermove", NIGHT_X, 1100, { pointerId: 2 });
    point(knob, "pointerup", NIGHT_X, 1150, { pointerId: 2 });
    expect(heldAt(knob)).toBe("");
    expect(onChange).not.toHaveBeenCalled();
    point(knob, "pointermove", NIGHT_X, 1200);
    point(knob, "pointerup", NIGHT_X, 1300);
    expect(onChange.mock.calls).toEqual([[false]]);
  });

  it("ends when the side is changed from outside, and says nothing of it", () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(LEFT, 0, 69, 36),
    );
    const onChange = vi.fn();
    const { rerender } = render(
      <DayNightSwitch checked label="Light theme" onCheckedChange={onChange} />,
    );
    const knob = screen.getByRole("switch");
    point(knob, "pointerdown", DAY_X, 1000);
    point(knob, "pointermove", DAY_X - 10, 1100);
    expect(knob).toHaveAttribute("data-held");
    rerender(
      <DayNightSwitch
        checked={false}
        label="Light theme"
        onCheckedChange={onChange}
      />,
    );
    expect(knob).not.toHaveAttribute("data-held");
    expect(heldAt(knob)).toBe("");
    point(knob, "pointermove", DAY_X, 1200);
    point(knob, "pointerup", DAY_X, 1300);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("waits on its new side for a page that is slow to change", () => {
    vi.useFakeTimers();
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(LEFT, 0, 69, 36),
    );
    render(
      <DayNightSwitch checked label="Light theme" onCheckedChange={vi.fn()} />,
    );
    const knob = screen.getByRole("switch");
    drag(knob, DAY_X, NIGHT_X);
    expect(knob).toHaveAttribute("aria-checked", "true");
    expect(heldAt(knob)).toBe("0");
    act(() => {
      vi.advanceTimersByTime(WAIT_MS - 1);
    });
    expect(heldAt(knob)).toBe("0");
    // The page kept the day: the switch shows that, and not what was dragged.
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(heldAt(knob)).toBe("");
  });

  it("can be taken up again while it waits", () => {
    vi.useFakeTimers();
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(LEFT, 0, 69, 36),
    );
    const onChange = vi.fn();
    render(
      <DayNightSwitch checked label="Light theme" onCheckedChange={onChange} />,
    );
    const knob = screen.getByRole("switch");
    drag(knob, DAY_X, NIGHT_X);
    point(knob, "pointerdown", NIGHT_X, 2000);
    act(() => {
      vi.advanceTimersByTime(WAIT_MS);
    });
    // It is held, so the wait that was running takes nothing away.
    expect(heldAt(knob)).toBe("0");
    point(knob, "pointermove", DAY_X, 2100);
    point(knob, "pointerup", DAY_X, 2200);
    expect(onChange.mock.calls).toEqual([[false]]);
    expect(heldAt(knob)).toBe("");
  });

  it("leaves no wait behind when it leaves the page", () => {
    vi.useFakeTimers();
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(LEFT, 0, 69, 36),
    );
    const { unmount } = render(
      <DayNightSwitch checked label="Light theme" onCheckedChange={vi.fn()} />,
    );
    drag(screen.getByRole("switch"), DAY_X, NIGHT_X);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
