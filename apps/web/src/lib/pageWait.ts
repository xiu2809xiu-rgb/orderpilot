import { whenIdle } from "./deferred";

// The shell fetches what a person may open next, such as the palette and the
// menus, so that it opens without a wait. On a slow network those files shared
// the line with the page that the person was already waiting for, and the page
// came later. So they wait until the page is there (ADR 0139).

/**
 * A page that does not come, such as from a server that gives no answer, holds
 * the rest back no longer than this. It is long, because on a slow line a page
 * takes its time, and the rest would come between again. Whoever asks for
 * something meanwhile gets it at once.
 */
export const LONGEST_WAIT_MS = 30_000;

/** How many placeholders of a page are on the screen. */
let placeholders = 0;
const waiting = new Set<() => void>();

/** A page's placeholder is on the screen. Returns the way to say that it has gone. */
export function pageOnItsWay(): () => void {
  placeholders += 1;
  return () => {
    placeholders -= 1;
    // One placeholder may make way for another in the same step, and the page
    // is no nearer then. So this looks when the step is over.
    queueMicrotask(() => {
      if (placeholders > 0) return;
      for (const start of waiting) start();
    });
  };
}

/**
 * Runs the task when no page is on its way: at once, or as soon as the last
 * placeholder has gone. Returns the way to call it off.
 */
export function whenThePageIsThere(task: () => void): () => void {
  if (placeholders === 0) {
    task();
    return () => undefined;
  }
  const start = () => {
    stop();
    task();
  };
  const timer = setTimeout(start, LONGEST_WAIT_MS);
  const stop = () => {
    clearTimeout(timer);
    waiting.delete(start);
  };
  waiting.add(start);
  return stop;
}

/**
 * As `whenIdle`, and never before the page: for what is fetched ahead, before
 * anybody has asked for it. Whoever opens it earlier gets it then. Returns a
 * cancel function, for an effect's clean-up.
 */
export function afterThePage(task: () => void): () => void {
  let stopIdle: (() => void) | undefined;
  const stopWaiting = whenThePageIsThere(() => {
    stopIdle = whenIdle(task);
  });
  return () => {
    stopWaiting();
    stopIdle?.();
  };
}
