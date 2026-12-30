import { withDeadline } from "../common/deadline.js";

/**
 * How long a caller waits for the queue to take a job. The shared Redis client
 * queues commands while Redis is away instead of failing them, so an add can
 * wait for ever, and a request or a sweep waiting on it would hang with it.
 */
export const ENQUEUE_LIMIT_MS = 2_000;

/**
 * True once the queue took the job, false when it did not within the limit. A
 * failure before the limit is the caller's to handle. A job taken after it
 * still runs, so its handler has to bear one that nobody counted on.
 */
export async function takenInTime(add: Promise<unknown>): Promise<boolean> {
  return (await withDeadline(add, ENQUEUE_LIMIT_MS)).done;
}
