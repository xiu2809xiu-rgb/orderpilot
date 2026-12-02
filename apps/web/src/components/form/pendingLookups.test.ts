import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOOKUP_WAIT_LIMIT_MS,
  PendingLookups,
  pendingLookupsOf,
} from "./pendingLookups";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Resolves to true once the promise has settled, so a test can ask "yet?". */
function watch(promise: Promise<void>) {
  const state = { done: false };
  void promise.then(() => {
    state.done = true;
  });
  return state;
}

describe("the lookups of a form that are resolving", () => {
  it("counts the lookups that began and have not ended", () => {
    const store = new PendingLookups();
    expect(store.count).toBe(0);
    const first = store.begin();
    const second = store.begin();
    expect(store.count).toBe(2);
    first();
    expect(store.count).toBe(1);
    second();
    expect(store.count).toBe(0);
  });

  it("an end counts once, however often it is called", () => {
    const store = new PendingLookups();
    const first = store.begin();
    store.begin();
    first();
    first();
    expect(store.count).toBe(1);
  });

  it("settled is already done when nothing is resolving", async () => {
    const store = new PendingLookups();
    const asked = watch(store.settled());
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.done).toBe(true);
  });

  it("settled waits for every lookup, then resolves without waiting out the limit", async () => {
    const store = new PendingLookups();
    const first = store.begin();
    const second = store.begin();
    const asked = watch(store.settled());
    first();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.done).toBe(false);
    second();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.done).toBe(true);
    // The limit's own timer is cleared, so nothing is left to fire later.
    expect(vi.getTimerCount()).toBe(0);
  });

  it("settled stops waiting at the limit, with a lookup still resolving", async () => {
    const store = new PendingLookups();
    store.begin();
    const asked = watch(store.settled());
    await vi.advanceTimersByTimeAsync(LOOKUP_WAIT_LIMIT_MS - 1);
    expect(asked.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked.done).toBe(true);
    expect(store.count).toBe(1);
  });

  it("the limit is four seconds, and a shorter one can be given", async () => {
    expect(LOOKUP_WAIT_LIMIT_MS).toBe(4000);
    const store = new PendingLookups();
    store.begin();
    const asked = watch(store.settled(50));
    await vi.advanceTimersByTimeAsync(50);
    expect(asked.done).toBe(true);
  });

  it("tells a listener when a save starts and stops waiting, once per change", () => {
    const store = new PendingLookups();
    const heard = vi.fn();
    const stop = store.subscribe(heard);
    store.setSaveWaiting(true);
    store.setSaveWaiting(true);
    expect(store.isSaveWaiting()).toBe(true);
    store.setSaveWaiting(false);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    store.setSaveWaiting(true);
    expect(heard).toHaveBeenCalledTimes(2);
  });
});

describe("one store per form", () => {
  it("gives the same store for the same control and another for another", () => {
    const one = {};
    const other = {};
    expect(pendingLookupsOf(one)).toBe(pendingLookupsOf(one));
    expect(pendingLookupsOf(one)).not.toBe(pendingLookupsOf(other));
  });

  it("two forms do not see each other's lookups or saves", async () => {
    const one = pendingLookupsOf({});
    const other = pendingLookupsOf({});
    one.begin();
    one.setSaveWaiting(true);
    expect(other.count).toBe(0);
    expect(other.isSaveWaiting()).toBe(false);
    const asked = watch(other.settled());
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.done).toBe(true);
  });
});
