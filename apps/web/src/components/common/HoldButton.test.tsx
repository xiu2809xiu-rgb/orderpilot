import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pressOnce, pressTwice } from "@/test/pressTwice";
import { HoldButton } from "./HoldButton";
import type { Progress } from "./useProgress";

const REST = "Hold to void order";
const AGAIN = "Press again to confirm";
const LET_GO = "Let go to confirm";

const MOUSE = { pointerId: 1, isPrimary: true, button: 0 };

const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const button = () => screen.getByRole("button");

/** As a browser does it: the click comes with the release. */
const press = (ms: number, pointer = MOUSE) => {
  fireEvent.pointerDown(button(), pointer);
  wait(ms);
  fireEvent.pointerUp(button(), pointer);
  fireEvent.click(button());
};
const pressKey = (ms: number, key = " ") => {
  fireEvent.keyDown(button(), { key });
  wait(ms);
  fireEvent.keyUp(button(), { key });
};

function draw(props: Partial<React.ComponentProps<typeof HoldButton>> = {}) {
  const onConfirm = vi.fn();
  const part = (more: typeof props = {}) => (
    <HoldButton progress="idle" onConfirm={onConfirm} {...props} {...more}>
      {REST}
    </HoldButton>
  );
  const { rerender, unmount } = render(part());
  return {
    onConfirm,
    unmount,
    now: (more: typeof props) => {
      rerender(part(more));
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("A button that is held to confirm", () => {
  it("confirms when it is let go of after a second, and not before", () => {
    const { onConfirm } = draw();
    fireEvent.pointerDown(button(), MOUSE);
    expect(button()).toHaveAccessibleName(REST);
    expect(button()).toHaveAttribute("data-hold", "holding");
    wait(999);
    expect(button()).toHaveAttribute("data-hold", "holding");
    wait(1);
    expect(button()).toHaveAccessibleName(LET_GO);
    expect(button()).toHaveAttribute("data-hold", "full");
    wait(5_000);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.pointerUp(button(), MOUSE);
    fireEvent.click(button());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("asks for a second press when it is let go of too soon, and waits for it as long as it takes", () => {
    const { onConfirm } = draw();
    press(400);
    expect(button()).toHaveAccessibleName(AGAIN);
    expect(button()).toHaveAttribute("data-hold", "once");
    wait(60_000);
    expect(button()).toHaveAccessibleName(AGAIN);
    expect(onConfirm).not.toHaveBeenCalled();
    press(20);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("says that letting go confirms as soon as the second press begins", () => {
    draw();
    press(20);
    wait(500);
    fireEvent.pointerDown(button(), MOUSE);
    expect(button()).toHaveAccessibleName(LET_GO);
  });

  it.each([
    ["quick", 40],
    ["slow", 900],
  ])("takes a double-click for one press: a %s one", (_, ms) => {
    const { onConfirm } = draw();
    press(60);
    wait(120);
    press(ms);
    expect(button()).toHaveAccessibleName(AGAIN);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("judges a press by the times of its events, not by when the page comes to them", () => {
    const { onConfirm } = draw();
    const down = new Event("pointerdown", { bubbles: true });
    const up = new Event("pointerup", { bubbles: true });
    for (const [event, at] of [
      [down, 10_000],
      [up, 10_090],
    ] as const) {
      Object.assign(event, MOUSE);
      Object.defineProperty(event, "timeStamp", { value: at });
    }
    fireEvent(button(), down);
    // The page was busy for so long that the second had passed when it read the release.
    wait(1_500);
    fireEvent(button(), up);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(button()).toHaveAccessibleName(AGAIN);
  });

  it("takes it back when the pointer slides off, also when it comes back", () => {
    const { onConfirm } = draw();
    fireEvent.pointerDown(button(), MOUSE);
    wait(1_200);
    fireEvent.pointerLeave(button(), MOUSE);
    expect(button()).toHaveAccessibleName(REST);
    expect(button()).toHaveAttribute("data-hold", "rest");
    fireEvent.pointerUp(button(), MOUSE);
    fireEvent.click(button());
    expect(button()).toHaveAccessibleName(REST);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("stays at rest when it was left before the second had passed", () => {
    draw();
    fireEvent.pointerDown(button(), MOUSE);
    wait(400);
    fireEvent.pointerLeave(button(), MOUSE);
    wait(2_000);
    expect(button()).toHaveAttribute("data-hold", "rest");
  });

  it("takes it back when the browser takes the finger away", () => {
    const { onConfirm } = draw();
    fireEvent.pointerDown(button(), MOUSE);
    wait(1_200);
    fireEvent.pointerCancel(button(), MOUSE);
    expect(button()).toHaveAccessibleName(REST);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("keeps the first press when the pointer only passes over it", () => {
    draw();
    press(20);
    fireEvent.pointerLeave(button(), MOUSE);
    expect(button()).toHaveAccessibleName(AGAIN);
  });

  it("starts again when the focus leaves it", () => {
    const { onConfirm } = draw();
    press(20);
    fireEvent.blur(button());
    expect(button()).toHaveAccessibleName(REST);
    wait(1_000);
    press(20);
    expect(button()).toHaveAccessibleName(AGAIN);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it.each([
    ["another button of the mouse", { ...MOUSE, button: 2 }],
    ["a second finger", { ...MOUSE, isPrimary: false }],
  ])("does not listen to %s", (_, pointer) => {
    const { onConfirm } = draw();
    fireEvent.pointerDown(button(), pointer);
    wait(1_200);
    fireEvent.pointerUp(button(), pointer);
    expect(button()).toHaveAccessibleName(REST);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("lets a finger slide off, which the browser would keep to the words it touched", () => {
    draw();
    const words = screen.getByText(REST);
    const release = vi
      .spyOn(HTMLElement.prototype, "releasePointerCapture")
      .mockImplementation(() => undefined);
    const has = vi
      .spyOn(HTMLElement.prototype, "hasPointerCapture")
      .mockImplementation(function (this: Element) {
        return this === words;
      });
    fireEvent.pointerDown(words, MOUSE);
    expect(release).toHaveBeenCalledWith(1);
    expect(release.mock.contexts).toEqual([words]);
    release.mockRestore();
    has.mockRestore();
  });

  it("sets no pointer free that it was not given, because a browser throws at that", () => {
    draw();
    const release = vi.spyOn(HTMLElement.prototype, "releasePointerCapture");
    fireEvent.pointerDown(button(), MOUSE);
    expect(release).not.toHaveBeenCalled();
    release.mockRestore();
  });

  it("opens no menu under a finger that rests on it, and leaves a right click alone", () => {
    draw();
    expect(fireEvent.contextMenu(button())).toBe(true);
    fireEvent.pointerDown(button(), MOUSE);
    expect(fireEvent.contextMenu(button())).toBe(false);
  });
});

describe("The same from a keyboard", () => {
  it.each([
    ["Space", " "],
    ["Enter", "Enter"],
  ])("confirms after a second of %s", (_, key) => {
    const { onConfirm } = draw();
    // False: the browser is kept from pressing the button by itself.
    expect(fireEvent.keyDown(button(), { key })).toBe(false);
    wait(500);
    fireEvent.keyDown(button(), { key, repeat: true });
    wait(500);
    expect(button()).toHaveAccessibleName(LET_GO);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(fireEvent.keyUp(button(), { key })).toBe(false);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("confirms with two presses", () => {
    const { onConfirm } = draw();
    pressKey(80, "Enter");
    expect(button()).toHaveAccessibleName(AGAIN);
    wait(500);
    pressKey(80, "Enter");
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("counts a key pressed with Cmd at once, because a Mac does not say when it is let go of", () => {
    const { onConfirm } = draw();
    const cmdEnter = () =>
      fireEvent.keyDown(button(), { key: "Enter", metaKey: true });
    expect(cmdEnter()).toBe(false);
    expect(button()).toHaveAccessibleName(AGAIN);
    fireEvent.keyDown(button(), { key: "Enter", metaKey: true, repeat: true });
    wait(2_000);
    expect(button()).toHaveAccessibleName(AGAIN);
    expect(onConfirm).not.toHaveBeenCalled();
    cmdEnter();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("does not count a key that was down before the button had the focus", () => {
    const { onConfirm } = draw();
    fireEvent.keyDown(button(), { key: "Enter", repeat: true });
    wait(1_200);
    fireEvent.keyUp(button(), { key: "Enter" });
    expect(button()).toHaveAccessibleName(REST);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("leaves every other key to the page", () => {
    draw();
    expect(fireEvent.keyDown(button(), { key: "Tab" })).toBe(true);
    expect(fireEvent.keyDown(button(), { key: "Escape" })).toBe(true);
    expect(fireEvent.keyUp(button(), { key: "a" })).toBe(true);
    expect(button()).toHaveAttribute("data-hold", "rest");
  });

  it("goes on when another key or the mouse is let go of meanwhile", () => {
    const { onConfirm } = draw();
    fireEvent.keyDown(button(), { key: " " });
    wait(600);
    fireEvent.keyDown(button(), { key: "Enter" });
    fireEvent.keyUp(button(), { key: "Enter" });
    fireEvent.pointerUp(button(), MOUSE);
    fireEvent.pointerLeave(button(), MOUSE);
    fireEvent.pointerCancel(button(), MOUSE);
    wait(400);
    expect(button()).toHaveAccessibleName(LET_GO);
    fireEvent.keyUp(button(), { key: " " });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("The same for whoever cannot hold", () => {
  it("confirms with two clicks that have nothing before them", () => {
    const { onConfirm } = draw();
    fireEvent.click(button());
    expect(button()).toHaveAccessibleName(AGAIN);
    wait(499);
    fireEvent.click(button());
    expect(onConfirm).not.toHaveBeenCalled();
    wait(500);
    fireEvent.click(button());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("is what the helper of the other tests does", () => {
    const { onConfirm } = draw();
    pressTwice(button());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("takes the focus with the first press where the browser does not give it, so that leaving takes it back", () => {
    draw();
    fireEvent.click(button());
    expect(button()).toHaveFocus();
    act(() => {
      button().blur();
    });
    expect(button()).toHaveAccessibleName(REST);
  });

  it("tells a screen reader how, and what the first press did", () => {
    draw();
    expect(button()).toHaveAccessibleDescription("Or press it twice.");
    expect(screen.getByText("Or press it twice.")).not.toBeVisible();
    const status = screen.getByRole("status");
    // There from the start, or its first words would not be heard.
    expect(status).toBeEmptyDOMElement();
    expect(button()).not.toContainElement(status);
    press(20);
    expect(status).toHaveTextContent(
      /^Not done yet\. Press again to confirm\.$/,
    );
    wait(500);
    fireEvent.pointerDown(button(), MOUSE);
    expect(status).toHaveTextContent(/^Let go to confirm$/);
    fireEvent.pointerLeave(button(), MOUSE);
    expect(status).toBeEmptyDOMElement();
  });

  it("does not say that letting go confirms once it has", () => {
    draw();
    const status = screen.getByRole("status");
    press(1_000);
    expect(button()).toHaveAttribute("data-hold", "full");
    expect(status).toBeEmptyDOMElement();
    wait(1_000);
    pressTwice(button());
    expect(button()).toHaveAttribute("data-hold", "full");
    expect(status).toBeEmptyDOMElement();
  });
});

describe("What the button of a hard step does not do", () => {
  it("sends no form by itself", () => {
    draw();
    expect(button()).toHaveAttribute("type", "button");
  });

  it("holds nothing while something is missing, and asks for it at once", () => {
    const { onConfirm, now } = draw({ ready: false });
    fireEvent.pointerDown(button(), MOUSE);
    wait(1_200);
    expect(button()).toHaveAttribute("data-hold", "rest");
    fireEvent.pointerUp(button(), MOUSE);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(button());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    // The browser presses it by itself, as every other button.
    expect(fireEvent.keyDown(button(), { key: "Enter" })).toBe(true);
    expect(fireEvent.keyUp(button(), { key: " " })).toBe(true);
    expect(button()).toHaveAttribute("data-hold", "rest");
    now({ ready: true });
    wait(500);
    press(20);
    expect(button()).toHaveAccessibleName(AGAIN);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["while it works", { progress: "working" as Progress }],
    ["while it cannot be used", { disabled: true }],
  ])("does nothing %s", (_, props) => {
    const { onConfirm } = draw(props);
    press(1_200);
    expect(fireEvent.keyDown(button(), { key: "Enter" })).toBe(true);
    expect(fireEvent.keyUp(button(), { key: "Enter" })).toBe(true);
    pressTwice(button());
    expect(onConfirm).not.toHaveBeenCalled();
    expect(button()).toHaveAccessibleName(REST);
  });

  it("does nothing when it goes out of use while it is held", () => {
    const { onConfirm, now } = draw();
    fireEvent.pointerDown(button(), MOUSE);
    wait(1_200);
    now({ disabled: true });
    now({ disabled: false });
    fireEvent.pointerUp(button(), MOUSE);
    expect(button()).toHaveAccessibleName(REST);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("leaves nothing running when it goes while it is held", () => {
    const { unmount } = draw();
    fireEvent.pointerDown(button(), MOUSE);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("What it shows of its work", () => {
  it("stays full from the release until the work has ended, and is at rest after a failure", () => {
    const { onConfirm, now } = draw();
    press(1_000);
    expect(button()).toHaveAttribute("data-hold", "full");
    now({ progress: "working" });
    expect(button()).toHaveAttribute("data-hold", "full");
    expect(button()).toHaveAttribute("aria-busy", "true");
    expect(button()).toHaveAccessibleName(REST);
    now({ progress: "idle" });
    expect(button()).toHaveAttribute("data-hold", "rest");
    wait(1_000);
    press(20);
    expect(button()).toHaveAccessibleName(AGAIN);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("confirms once, however many presses wait behind a page that is busy", () => {
    const { onConfirm } = draw();
    pressTwice(button());
    for (let more = 0; more < 4; more++) pressOnce(button());
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("goes back to rest when the page did not begin", () => {
    draw();
    press(1_000);
    wait(99);
    expect(button()).toHaveAttribute("data-hold", "full");
    wait(1);
    expect(button()).toHaveAttribute("data-hold", "rest");
  });

  it("is a red button, and gives its fill the time that the hold takes", () => {
    draw();
    expect(button()).toHaveAttribute("data-variant", "destructive");
    expect(button().style.getPropertyValue("--hold-time")).toBe("1000ms");
  });
});
