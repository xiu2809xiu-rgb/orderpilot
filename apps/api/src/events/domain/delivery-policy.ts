const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** How long a claimed event is left to the run that claimed it. After that another run may take it, so a crash costs a minute. */
export const CLAIM_MS = MINUTE_MS;

/** How long a delivered event is kept, for whoever has to find out what was sent. */
export const KEEP_DELIVERED_MS = 7 * DAY_MS;

/** How long a handler may work on one event. What takes longer is a row and a job of its own. */
export const HANDLER_LIMIT_MS = 5_000;

/**
 * How long the transaction of a handler can stay open: its work, with room for
 * the note and the commit. So this is the longest that whoever deletes the
 * record of an event waits for a handler.
 */
export const HANDLING_LIMIT_MS = 2 * HANDLER_LIMIT_MS;

/** How long the completer of an event may wait for the other system. */
export const COMPLETER_LIMIT_MS = 20_000;

/**
 * A handler that fails is a fault somebody has to repair, so about an hour is
 * soon enough. A little less than one: while nobody uses the site the delivery
 * looks once an hour (ADR 0112), and what failed at one look must be due at the
 * next.
 */
const LONGEST_WAIT_MS = 55 * MINUTE_MS;

/** A completer fails while the other system is away. That comes back by itself, and its events should follow soon after. */
const LONGEST_COMPLETER_WAIT_MS = 5 * MINUTE_MS;

const doubling = (failures: number, longestMs: number): number =>
  Math.min(MINUTE_MS * 2 ** Math.max(0, failures - 1), longestMs);

/**
 * How long an event waits after this many failed runs: 1 minute, then 2, 4, 8
 * and so on, and never more than 55. There is no last try. An event that keeps
 * failing is a fault to repair, and it is delivered once it is.
 */
export function waitAfterFailures(failures: number): number {
  return doubling(failures, LONGEST_WAIT_MS);
}

/** How long an event waits after its completer has failed this many times: 1 minute, 2, 4, then 5 each time. */
export function waitForCompleter(failures: number): number {
  return doubling(failures, LONGEST_COMPLETER_WAIT_MS);
}
