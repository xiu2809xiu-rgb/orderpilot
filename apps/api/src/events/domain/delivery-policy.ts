const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** How long a claimed event is left to the run that claimed it. After that another run may take it, so a crash costs a minute. */
export const CLAIM_MS = MINUTE_MS;

/** How long a delivered event is kept, for whoever has to find out what was sent. */
export const KEEP_DELIVERED_MS = 7 * DAY_MS;

/** How long one run of a handler may take, unless it asks for longer. */
export const HANDLER_LIMIT_MS = 5_000;

/** How long the completer of an event may wait for the other system. */
export const COMPLETER_LIMIT_MS = 20_000;

const LONGEST_WAIT_MS = 60 * MINUTE_MS;

/**
 * How long an event waits after this many failed runs: 1 minute, then 2, 4, 8
 * and so on, and never more than an hour. There is no last try. An event that
 * keeps failing is a fault to repair, and it is delivered once it is.
 */
export function waitAfterFailures(failures: number): number {
  return Math.min(MINUTE_MS * 2 ** Math.max(0, failures - 1), LONGEST_WAIT_MS);
}
