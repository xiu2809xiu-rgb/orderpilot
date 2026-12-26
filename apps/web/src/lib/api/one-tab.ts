const QUEUE = "orderpilot.session-renewal";

/**
 * Longer than a turn can take. A tab asks who is signed in and then renews at
 * most once each, and each of the two gives up after 15 seconds.
 */
export const LONGEST_TURN_MS = 35_000;

/** Runs the work when it is this tab's turn. */
export type Turn = <T>(work: () => Promise<T>) => Promise<T>;

/** The tab whose turn it is, by the id the browser gives it. */
async function whoseTurn(
  locks: LockManager,
  queue: string,
): Promise<string | undefined> {
  const { held } = await locks.query();
  return held?.find(({ name }) => name === queue)?.clientId;
}

async function inTurn<T>(
  locks: LockManager,
  queue: string,
  work: () => Promise<T>,
): Promise<T> {
  const before = await whoseTurn(locks, queue);
  const waiting = new AbortController();
  const limit = setTimeout(() => {
    waiting.abort();
  }, LONGEST_TURN_MS);
  try {
    return await locks.request(queue, { signal: waiting.signal }, () => {
      clearTimeout(limit);
      return work();
    });
  } catch (error) {
    if (!waiting.signal.aborted) throw error;
  } finally {
    clearTimeout(limit);
  }
  const now = await whoseTurn(locks, queue);
  // Another tab by now: the queue moves, and this one waits on. The same tab
  // for longer than a turn can take: it is frozen, so the tabs behind it take
  // turns among themselves.
  const next = now === undefined || now !== before ? queue : `${queue}+${now}`;
  return inTurn(locks, next, work);
}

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
  const turn = { begun: false };
  try {
    return await inTurn(locks, QUEUE, () => {
      turn.begun = true;
      return work();
    });
  } catch (error) {
    // What the work itself threw is the caller's. Otherwise the browser gave
    // out no turn at all, and the work still has to be done.
    if (turn.begun) throw error;
    return await work();
  }
};
