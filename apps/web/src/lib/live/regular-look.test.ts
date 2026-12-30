import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REST_AFTER_MS } from "@/lib/presence";
import { LOOK_MS, RegularLook } from "./regular-look";

const use = () => {
  window.dispatchEvent(new Event("pointermove"));
};
const pass = (ms: number) => {
  vi.advanceTimersByTime(ms);
};

const look = vi.fn();
let regular: RegularLook;

beforeEach(() => {
  vi.useFakeTimers();
  // Somebody has just opened the page.
  use();
  look.mockReset();
  regular = new RegularLook(look);
});

afterEach(() => {
  regular.stop();
  vi.useRealTimers();
});

describe("a regular look", () => {
  it("comes every half minute, from half a minute after the start", () => {
    pass(LOOK_MS);
    expect(look).not.toHaveBeenCalled();

    regular.start();
    pass(LOOK_MS - 1);
    expect(look).not.toHaveBeenCalled();
    pass(1);
    expect(look).toHaveBeenCalledOnce();
    pass(LOOK_MS * 3);
    expect(look).toHaveBeenCalledTimes(4);
  });

  it("does not come more often, or later, when it is started again", () => {
    regular.start();
    pass(LOOK_MS / 2);
    regular.start();
    pass(LOOK_MS / 2);
    expect(look).toHaveBeenCalledOnce();
    pass(LOOK_MS);
    expect(look).toHaveBeenCalledTimes(2);
  });

  it("ends when it is stopped, and begins again with a whole wait", () => {
    regular.start();
    pass(LOOK_MS - 1);
    regular.stop();
    expect(vi.getTimerCount()).toBe(0);
    pass(LOOK_MS);
    expect(look).not.toHaveBeenCalled();

    regular.start();
    pass(LOOK_MS - 1);
    expect(look).not.toHaveBeenCalled();
    pass(1);
    expect(look).toHaveBeenCalledOnce();
  });
});

describe("a regular look that nobody would see", () => {
  /** Nobody uses the page, for a whole night. */
  const leave = () => {
    pass(REST_AFTER_MS + LOOK_MS);
    look.mockClear();
    pass(REST_AFTER_MS * 20);
  };

  it("waits, and comes as soon as somebody is back", () => {
    regular.start();
    leave();
    expect(look).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    use();
    expect(look).toHaveBeenCalledOnce();
    // From then on it comes as before, however much they do.
    use();
    pass(LOOK_MS - 1);
    expect(look).toHaveBeenCalledOnce();
    pass(1);
    expect(look).toHaveBeenCalledTimes(2);
  });

  it("does not come once it was stopped in the meantime", () => {
    regular.start();
    leave();
    regular.stop();
    use();
    pass(LOOK_MS);
    expect(look).not.toHaveBeenCalled();
  });

  it("is not started a second time while it waits for them", () => {
    regular.start();
    leave();
    regular.start();
    use();
    expect(look).toHaveBeenCalledOnce();
    pass(LOOK_MS);
    expect(look).toHaveBeenCalledTimes(2);
  });
});
