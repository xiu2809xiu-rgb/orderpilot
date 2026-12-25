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
    expect(store.count).toBe(0);
  });

  it("a shorter limit can be given than the default one", async () => {
    const store = new PendingLookups();
    store.begin();
    const asked = watch(store.settled(50));
    await vi.advanceTimersByTimeAsync(50);
    expect(asked.done).toBe(true);
  });

  it("the default limit is a backstop of 30 seconds, past the 15 the client gives a request", async () => {
    expect(LOOKUP_WAIT_LIMIT_MS).toBe(30_000);
    const store = new PendingLookups();
    store.begin();
    const asked = watch(store.settled());
    await vi.advanceTimersByTimeAsync(15_000);
    expect(asked.done).toBe(false);
  });

  it("at the limit every lookup still resolving is told once, and no longer counts", async () => {
    const store = new PendingLookups();
    const first = vi.fn();
    const second = vi.fn();
    store.begin(first);
    store.begin(second);
    const asked = watch(store.settled(1000));
    await vi.advanceTimersByTimeAsync(999);
    expect(first).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(asked.done).toBe(true);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(store.count).toBe(0);
    // A later save at its own limit finds nothing resolving to tell again.
    await store.settled(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(first).toHaveBeenCalledTimes(1);
  });

  it("a lookup that ended before the limit is not told, and the end that comes after is harmless", async () => {
    const store = new PendingLookups();
    const early = vi.fn();
    const late = vi.fn();
    const endEarly = store.begin(early);
    const endLate = store.begin(late);
    const asked = watch(store.settled(1000));
    endEarly();
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked.done).toBe(true);
    expect(early).not.toHaveBeenCalled();
    expect(late).toHaveBeenCalledTimes(1);
    endLate();
    expect(store.count).toBe(0);
  });

  it("nothing is told when the wait ends in time", async () => {
    const store = new PendingLookups();
    const told = vi.fn();
    const end = store.begin(told);
    const asked = watch(store.settled(1000));
    await vi.advanceTimersByTimeAsync(500);
    end();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked.done).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(told).not.toHaveBeenCalled();
  });

  it("the limit of a wait that ended in time does not give up a lookup that began after it", async () => {
    const store = new PendingLookups();
    const end = store.begin();
    void store.settled(1000);
    await vi.advanceTimersByTimeAsync(500);
    end();
    const later = vi.fn();
    store.begin(later);
    await vi.advanceTimersByTimeAsync(2000);
    expect(later).not.toHaveBeenCalled();
    expect(store.count).toBe(1);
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

describe("the lookups that hold text naming no record", () => {
  it("gives the name as it is when asked, not as it was when held", () => {
    const store = new PendingLookups();
    let name = "lines.1.item";
    store.holdUnmatched({}, () => name);
    expect(store.unmatchedNames).toEqual(["lines.1.item"]);
    // A line above was removed: the same field now has another path.
    name = "lines.0.item";
    expect(store.unmatchedNames).toEqual(["lines.0.item"]);
  });
});
