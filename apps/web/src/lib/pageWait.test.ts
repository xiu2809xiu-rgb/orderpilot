import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LONGEST_WAIT_MS,
  afterThePage,
  pageOnItsWay,
  whenThePageIsThere,
} from "./pageWait";

/** The step in which a placeholder went is over. */
const stepOver = () => Promise.resolve();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("what waits for the page", () => {
  it("starts at once where no page is on its way", () => {
    const task = vi.fn();
    whenThePageIsThere(task);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("starts once, as soon as the placeholder has gone", async () => {
    const gone = pageOnItsWay();
    const task = vi.fn();
    whenThePageIsThere(task);
    await stepOver();
    expect(task).not.toHaveBeenCalled();

    gone();
    await stepOver();
    expect(task).toHaveBeenCalledTimes(1);

    const next = pageOnItsWay();
    next();
    await stepOver();
    vi.advanceTimersByTime(LONGEST_WAIT_MS);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("goes on waiting while one placeholder makes way for another", async () => {
    const first = pageOnItsWay();
    const task = vi.fn();
    whenThePageIsThere(task);
    first();
    const second = pageOnItsWay();
    await stepOver();
    expect(task).not.toHaveBeenCalled();

    second();
    await stepOver();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("waits no longer than that for a page that does not come", async () => {
    const gone = pageOnItsWay();
    const task = vi.fn();
    whenThePageIsThere(task);
    vi.advanceTimersByTime(LONGEST_WAIT_MS - 1);
    expect(task).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(task).toHaveBeenCalledTimes(1);

    gone();
    await stepOver();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("can be called off", async () => {
    const gone = pageOnItsWay();
    const task = vi.fn();
    const stop = whenThePageIsThere(task);
    stop();
    gone();
    await stepOver();
    vi.advanceTimersByTime(LONGEST_WAIT_MS);
    expect(task).not.toHaveBeenCalled();
  });
});

describe("what is fetched ahead", () => {
  let idle: Map<number, () => void>;
  beforeEach(() => {
    idle = new Map();
    vi.stubGlobal("requestIdleCallback", (task: () => void) => {
      idle.set(idle.size + 1, task);
      return idle.size;
    });
    vi.stubGlobal("cancelIdleCallback", (id: number) => idle.delete(id));
  });
  const browserIsIdle = () => {
    for (const task of idle.values()) task();
  };

  it("waits for the page, and then for an idle moment", async () => {
    const gone = pageOnItsWay();
    const task = vi.fn();
    afterThePage(task);
    await stepOver();
    browserIsIdle();
    expect(task).not.toHaveBeenCalled();

    gone();
    await stepOver();
    expect(task).not.toHaveBeenCalled();
    browserIsIdle();
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("can be called off before the page is there, and after", async () => {
    const gone = pageOnItsWay();
    const before = vi.fn();
    const after = vi.fn();
    const stopBefore = afterThePage(before);
    const stopAfter = afterThePage(after);
    stopBefore();
    gone();
    await stepOver();
    stopAfter();
    browserIsIdle();
    expect(before).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });
});
