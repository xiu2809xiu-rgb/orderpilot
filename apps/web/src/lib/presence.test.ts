import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Presence from "./presence";

const MINUTE = 60_000;

let visibility: DocumentVisibilityState = "visible";
/** The module of one tab: it starts to watch when it is loaded. */
let tab: typeof Presence;

async function openTab(state: DocumentVisibilityState = "visible") {
  visibility = state;
  vi.resetModules();
  tab = await import("./presence");
}
function look(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
}
const use = (sign = "pointermove") => {
  document.body.dispatchEvent(new Event(sign, { bubbles: true }));
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility,
  );
  await openTab();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("whether somebody is at the tab", () => {
  it("counts for half an hour, from the moment the page opens", () => {
    vi.advanceTimersByTime(30 * MINUTE - 1);
    expect(tab.isHere()).toBe(true);
    expect(tab.isResting()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(tab.isHere()).toBe(false);
    expect(tab.isResting()).toBe(true);
  });

  it.each([
    "pointermove",
    "pointerdown",
    "keydown",
    "wheel",
    "touchmove",
    "click",
    "focusin",
  ])("counts again from %s", (sign) => {
    vi.advanceTimersByTime(29 * MINUTE);
    use(sign);
    vi.advanceTimersByTime(29 * MINUTE);
    expect(tab.isHere()).toBe(true);
    vi.advanceTimersByTime(MINUTE);
    expect(tab.isHere()).toBe(false);
    use(sign);
    expect(tab.isHere()).toBe(true);
  });

  it("does not take it for a person when the page moves the focus to itself", () => {
    const main = document.createElement("main");
    main.id = "main";
    main.tabIndex = -1;
    document.body.append(main);
    const moved = vi.fn();
    main.addEventListener("focusin", moved);
    vi.advanceTimersByTime(30 * MINUTE);
    main.focus();
    expect(moved).toHaveBeenCalledOnce();
    expect(tab.isHere()).toBe(false);
    main.click();
    expect(tab.isHere()).toBe(true);
    main.remove();
  });

  it("sees a sign that a control keeps to itself", () => {
    const control = document.createElement("div");
    document.body.append(control);
    control.addEventListener("keydown", (event) => {
      event.stopPropagation();
    });
    vi.advanceTimersByTime(30 * MINUTE);
    control.dispatchEvent(new Event("keydown", { bubbles: true }));
    expect(tab.isHere()).toBe(true);
    control.remove();
  });

  it("is nobody while the tab is hidden, and somebody when it comes to the front", () => {
    look("hidden");
    expect(tab.isHere()).toBe(false);
    // Nobody sees it, so there is nobody to tell that it rests.
    expect(tab.isResting()).toBe(false);
    vi.advanceTimersByTime(60 * MINUTE);
    look("visible");
    expect(tab.isHere()).toBe(true);
  });
});

describe("being told of it", () => {
  function listen() {
    const told: boolean[] = [];
    const stop = tab.onPresence(() => {
      told.push(tab.isHere());
    });
    return { told, stop };
  }

  it("happens within a minute when somebody leaves, and at once when they are back", () => {
    const { told } = listen();
    vi.advanceTimersByTime(30 * MINUTE - 1);
    expect(told).toEqual([]);
    vi.advanceTimersByTime(MINUTE);
    expect(told).toEqual([false]);
    vi.advanceTimersByTime(90 * MINUTE);
    expect(told).toEqual([false]);
    use();
    expect(told).toEqual([false, true]);
    use();
    expect(told).toEqual([false, true]);
  });

  it("happens at once for a tab that is hidden and shown", () => {
    const { told } = listen();
    look("hidden");
    look("visible");
    expect(told).toEqual([false, true]);
  });

  it("happens when a computer wakes up, although nothing noticed that they had left", () => {
    const { told } = listen();
    vi.setSystemTime(Date.now() + 8 * 60 * MINUTE);
    use();
    expect(told).toEqual([false, true]);
  });

  it("happens when a tab that was opened behind another one comes to the front", async () => {
    await openTab("hidden");
    const { told } = listen();
    look("visible");
    expect(told).toEqual([true]);
  });

  it("ends when it is no longer wanted", () => {
    const { told, stop } = listen();
    stop();
    look("hidden");
    look("visible");
    expect(told).toEqual([]);
  });
});

describe("what a timer of the page's own wants to do", () => {
  it("is done at once while somebody is there", () => {
    const run = vi.fn();
    tab.whenHere(run);
    expect(run).toHaveBeenCalledOnce();
    look("hidden");
    look("visible");
    expect(run).toHaveBeenCalledOnce();
  });

  it("is done once when they are back, and not when it is noticed that they have left", () => {
    const run = vi.fn();
    vi.advanceTimersByTime(MINUTE / 2);
    use();
    vi.advanceTimersByTime(30 * MINUTE);
    // They have left, and the look that notices it comes half a minute later.
    tab.whenHere(run);
    vi.advanceTimersByTime(10 * MINUTE);
    expect(run).not.toHaveBeenCalled();
    use();
    expect(run).toHaveBeenCalledOnce();
    look("hidden");
    look("visible");
    expect(run).toHaveBeenCalledOnce();
  });

  it("is not done once it was called off", () => {
    const run = vi.fn();
    look("hidden");
    tab.whenHere(run)();
    look("visible");
    expect(run).not.toHaveBeenCalled();
  });
});
