import { useSyncExternalStore } from "react";

/**
 * The most a save holds back for lookups that are still resolving. It is a
 * backstop, not a patience: a lookup ends by itself when its search answers or
 * fails (the API client ends each request at 15 seconds), is stopped, the person
 * types again or presses Escape, or the field leaves the page. A search can be
 * several requests in a row, and on a slow connection that is well past a few
 * seconds, so the limit is longer than a lookup's own worst case is likely to
 * be. It exists so that a fault in that bookkeeping, or a search that crawls,
 * cannot hold Save for good.
 *
 * When it passes, the save runs without the lookups still resolving, and each
 * of them is told it was given up on. The rule: a save runs only when no lookup
 * of its form is resolving, and a lookup never picks by itself after a save has
 * run without it. Otherwise a late answer would fill the field and clear the
 * error of a save that had already failed, and the press would be lost again.
 */
export const LOOKUP_WAIT_LIMIT_MS = 30_000;

interface Resolving {
  giveUp: () => void;
}

const nothing = () => undefined;

/**
 * The lookups of one form that are resolving (their text was committed and the
 * search has not answered), and whether a save is waiting for them. A save that
 * reads the form while one is resolving would throw the person's press away:
 * the field holds no record until the answer is applied.
 */
export class PendingLookups {
  private readonly resolving = new Set<Resolving>();
  private saveWaiting = false;
  // Lookups that hold text naming no record, by field. The text lives in the
  // field alone, so the schema cannot see it: a save asks here instead. Each
  // holds a function, not a name: a line of the grid can move under its field
  // (a line above is removed, so lines.1.item becomes lines.0.item), and a name
  // kept at hold time would point at a path that no longer exists.
  private readonly unmatched = new Map<object, () => string>();
  private readonly listeners = new Set<() => void>();
  private readonly waiters = new Set<() => void>();

  get count(): number {
    return this.resolving.size;
  }

  /** The field names of the lookups that hold text naming no record. */
  get unmatchedNames(): string[] {
    return [...this.unmatched.values()].map((nameNow) => nameNow());
  }

  /**
   * `owner` is one lookup field; `nameNow` gives its path as it is when asked,
   * such as `lines.1.item`.
   */
  holdUnmatched(owner: object, nameNow: () => string): void {
    this.unmatched.set(owner, nameNow);
  }

  releaseUnmatched(owner: object): void {
    this.unmatched.delete(owner);
  }

  /**
   * Starts one lookup's wait. The function it returns ends it, and only once.
   * `giveUp` is called when a save stops waiting for this lookup at the limit,
   * and the wait is over from then on.
   */
  begin(giveUp: () => void = nothing): () => void {
    const entry: Resolving = { giveUp };
    this.resolving.add(entry);
    return () => {
      if (this.resolving.delete(entry) && this.resolving.size === 0) {
        this.release();
      }
    };
  }

  /**
   * Resolves when no lookup is resolving, or at `limitMs`, whichever is first.
   * At the limit every lookup still resolving is told once, and no longer counts.
   */
  settled(limitMs: number = LOOKUP_WAIT_LIMIT_MS): Promise<void> {
    if (this.resolving.size === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(() => {
        done();
        this.giveUpOnAll();
      }, limitMs);
      this.waiters.add(done);
    });
  }

  setSaveWaiting(waiting: boolean): void {
    if (this.saveWaiting === waiting) return;
    this.saveWaiting = waiting;
    this.listeners.forEach((listener) => {
      listener();
    });
  }

  readonly isSaveWaiting = (): boolean => this.saveWaiting;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private release(): void {
    [...this.waiters].forEach((done) => {
      done();
    });
  }

  private giveUpOnAll(): void {
    const given = [...this.resolving];
    // Out of the count first, so a lookup told here cannot be told again by a
    // later save, and is not seen as resolving by anything it triggers.
    this.resolving.clear();
    given.forEach((entry) => {
      entry.giveUp();
    });
  }
}

// Keyed by the form's control, so a form's store goes with the form.
const stores = new WeakMap<object, PendingLookups>();

export function pendingLookupsOf(control: object): PendingLookups {
  let store = stores.get(control);
  if (!store) {
    store = new PendingLookups();
    stores.set(control, store);
  }
  return store;
}

/** True while a save of this form waits for its lookups. */
export function useSaveWaiting(control: object): boolean {
  const store = pendingLookupsOf(control);
  return useSyncExternalStore(
    store.subscribe,
    store.isSaveWaiting,
    store.isSaveWaiting,
  );
}
