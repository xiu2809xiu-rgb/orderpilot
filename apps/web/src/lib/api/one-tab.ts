const LOCK = "orderpilot.session-renewal";

/**
 * A renewal gives up after 15 seconds, so a tab that has waited longer than
 * that is waiting for one that is frozen or gone, not for one at work.
 */
export const LONGEST_WAIT_MS = 20_000;

/** Runs the work when it is this tab's turn. */
export type Turn = <T>(work: () => Promise<T>) => Promise<T>;

/**
 * Runs the work while no other tab of this browser runs it. A refresh token
 * works once, and a second use ends the whole sign-in (ADR 0012), so two tabs
 * that wake up together must not both send it.
 *
 * Browsers give out locks on https and on localhost only. Anywhere else the
 * work simply runs, as it did before there was a lock.
 */
export const oneTabAtATime: Turn = async (work) => {
  const locks = (navigator as { locks?: LockManager }).locks;
  if (!locks) return work();
  const waiting = new AbortController();
  const limit = setTimeout(() => {
    waiting.abort();
  }, LONGEST_WAIT_MS);
  const turn = { begun: false };
  try {
    return await locks.request(LOCK, { signal: waiting.signal }, () => {
      turn.begun = true;
      return work();
    });
  } catch (error) {
    // What the work itself threw is the caller's. Otherwise no turn was given,
    // and the work still has to be done.
    if (turn.begun) throw error;
    return await work();
  } finally {
    clearTimeout(limit);
  }
};
