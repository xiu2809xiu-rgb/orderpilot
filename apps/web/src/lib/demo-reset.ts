import { ApiError } from "./api/errors";

/**
 * True when a session is over because the demo went back to its sample data
 * (ADR 0126). Every account and every record is another one since then.
 */
export function isDemoReset(error: unknown): boolean {
  return error instanceof ApiError && error.code === "DEMO_RESET";
}

/** A night and a half. */
const LATELY_MS = 36 * 60 * 60_000;

/**
 * Whether the demo starts fresh every night, as far as anybody can tell from
 * the last time it did. A reset that is held, or that failed for some nights,
 * is not promised to anybody.
 */
export function startsFreshNightly(
  lastReset: string | undefined,
  now = Date.now(),
): boolean {
  return lastReset !== undefined && now - Date.parse(lastReset) < LATELY_MS;
}
