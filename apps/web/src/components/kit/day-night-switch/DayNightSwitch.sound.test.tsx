import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { byAPerson } from "./byAPerson";
import { Chime } from "./chime";
import { DayNightSwitch } from "./DayNightSwitch";
import { DAY_X, NIGHT_X, clickAt, drag, renderSwitch } from "./dayNightTestKit";

// A test cannot make a trusted event, so it says itself who pressed.
vi.mock("./byAPerson", () => ({ byAPerson: vi.fn(() => true) }));

const play = vi.spyOn(Chime.prototype, "play").mockReturnValue(undefined);
const stop = vi.spyOn(Chime.prototype, "stop").mockReturnValue(undefined);

beforeEach(() => {
  vi.mocked(byAPerson).mockReturnValue(true);
});
afterEach(() => {
  play.mockClear();
  stop.mockClear();
});

describe("the sound of the day-night switch", () => {
  it("comes with a person's press, for the side they switch to", () => {
    const { knob } = renderSwitch();
    clickAt(knob, 1000);
    expect(play.mock.calls).toEqual([[false]]);
    clickAt(knob, 2000);
    expect(play.mock.calls).toEqual([[false], [true]]);
  });

  it("is on when nobody says otherwise", () => {
    render(<DayNightSwitch checked label="Light theme" />);
    clickAt(screen.getByRole("switch"), 1000);
    expect(play.mock.calls).toEqual([[false]]);
  });

  it("comes once with a drag that switches", () => {
    const { knob } = renderSwitch();
    drag(knob, DAY_X, NIGHT_X);
    expect(play.mock.calls).toEqual([[false]]);
  });

  it("does not come with a drag that goes back", () => {
    const { knob } = renderSwitch();
    drag(knob, DAY_X, DAY_X - 10);
    expect(play).not.toHaveBeenCalled();
  });

  it("does not come with a press that a script made", () => {
    vi.mocked(byAPerson).mockReturnValue(false);
    const { knob, onChange } = renderSwitch();
    clickAt(knob, 1000);
    expect(onChange).toHaveBeenCalledOnce();
    expect(play).not.toHaveBeenCalled();
  });

  it("does not come with a change from outside, and not when it is turned off", () => {
    const { rerender } = render(<DayNightSwitch checked label="Light theme" />);
    rerender(<DayNightSwitch checked={false} label="Light theme" />);
    expect(play).not.toHaveBeenCalled();
    rerender(<DayNightSwitch checked label="Light theme" sound={false} />);
    clickAt(screen.getByRole("switch"), 1000);
    expect(play).not.toHaveBeenCalled();
  });

  it("stops when the switch leaves the page", () => {
    const { unmount } = render(<DayNightSwitch checked label="Light theme" />);
    expect(stop).not.toHaveBeenCalled();
    unmount();
    expect(stop).toHaveBeenCalledOnce();
  });
});
