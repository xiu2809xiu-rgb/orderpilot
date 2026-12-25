export interface RetryOptions {
  readonly maxAttempts: number;
  readonly baseMs: number;
  readonly capMs: number;
  /** The longest a server's Retry-After may make us wait. */
  readonly maxRetryAfterMs: number;
}

export const DEFAULT_RETRY_OPTIONS = {
  baseMs: 200,
  capMs: 2_000,
  maxRetryAfterMs: 10_000,
} as const;

export type Outcome =
  | {
      readonly kind: "status";
      readonly status: number;
      readonly retryAfter: string | null;
    }
  | { readonly kind: "network" | "timeout" };

export interface RetryInput {
  /** The attempt that just ended, counted from 1. */
  readonly attempt: number;
  readonly outcome: Outcome;
  /** False for a call that changes something on the server. */
  readonly retryable: boolean;
  /** From the injected clock, never `Date.now()`. */
  readonly now: Date;
  /** What is left of the operation's shared deadline. */
  readonly remainingMs: number;
}

export type RetryDecision =
  | { readonly retry: true; readonly delayMs: number }
  | { readonly retry: false };

/** Statuses that say "try again": the server or the path to it, not the request. */
const RETRIED_STATUSES: ReadonlySet<number> = new Set([
  408, 429, 500, 502, 503, 504,
]);

/**
 * Whether and when to try a call again: exponential back-off with full
 * jitter, a server's Retry-After when it asks for longer, and never past the
 * operation's deadline. Pure: the random source and the time come in, so a
 * test can fix both. A 401 is not decided here, because the client signs in
 * again once, outside this budget.
 */
export class RetryPolicy {
  constructor(
    private readonly options: RetryOptions,
    private readonly random: () => number,
  ) {}

  decide(input: RetryInput): RetryDecision {
    const { attempt, outcome, retryable, now, remainingMs } = input;
    if (!retryable || attempt >= this.options.maxAttempts)
      return { retry: false };
    if (outcome.kind === "status" && !RETRIED_STATUSES.has(outcome.status)) {
      return { retry: false };
    }
    const { baseMs, capMs, maxRetryAfterMs } = this.options;
    const ceiling = Math.min(capMs, baseMs * 2 ** (attempt - 1));
    let delayMs = this.random() * ceiling;
    if (outcome.kind === "status") {
      const asked = retryAfterMs(outcome.retryAfter, now);
      if (asked !== null && asked > delayMs) {
        delayMs = Math.min(asked, maxRetryAfterMs);
      }
    }
    if (delayMs >= remainingMs) return { retry: false };
    return { retry: true, delayMs };
  }
}

/** Whole seconds or an HTTP date, in milliseconds from `now`. Anything else is ignored. */
function retryAfterMs(value: string | null, now: Date): number | null {
  if (value === null) return null;
  const text = value.trim();
  if (/^\d{1,9}$/.test(text)) return Number(text) * 1000;
  // Date.parse reads many things as dates ("12:30", "-5"), so a real one must have letters.
  if (!/[A-Za-z]/.test(text)) return null;
  const at = Date.parse(text);
  if (Number.isNaN(at)) return null;
  return Math.max(0, at - now.getTime());
}
