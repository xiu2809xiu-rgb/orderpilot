import { useSyncExternalStore } from "react";

/**
 * How long a save holds back for a lookup that has not answered. A search that
 * is stuck must not freeze the Save button for good: past this, the save runs
 * and validation says what is missing.
 */
export const LOOKUP_WAIT_LIMIT_MS = 4000;

/**
 * The lookups of one form that are resolving (their text was committed and the
 * search has not answered), and whether a save is waiting for them. A save that
 * reads the form while one is resolving would throw the person's press away:
 * the field holds no record until the answer is applied.
 */
export class PendingLookups {
  private resolving = 0;
  private saveWaiting = false;
  private readonly listeners = new Set<() => void>();
  private readonly waiters = new Set<() => void>();

  get count(): number {
    return this.resolving;
  }

  /** Starts one lookup's wait. The function it returns ends it, and only once. */
  begin(): () => void {
    this.resolving += 1;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.resolving -= 1;
      if (this.resolving === 0) this.release();
    };
  }

  /** Resolves when no lookup is resolving, or after `limitMs`, whichever is first. */
  settled(limitMs: number = LOOKUP_WAIT_LIMIT_MS): Promise<void> {
    if (this.resolving === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, limitMs);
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
