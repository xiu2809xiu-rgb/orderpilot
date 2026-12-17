/** What a person's question was counted against, and how to hand it back. */
export type Take =
  | { readonly taken: true; readonly release: () => void }
  | { readonly taken: false; readonly retryAfterSeconds: number };

/** Sweeping every key on every call would cost more than the few keys left over; do it only when they pile up. */
const SWEEP_ABOVE_KEYS = 1000;

/**
 * Who a question is counted for: the person, and in a demo sign-in the one
 * session, as the conversations are scoped. A demo gives everyone of a role
 * the same user, so the user alone would make testers share one allowance.
 */
export function windowKeyOf(scope: {
  readonly userId: string;
  readonly sessionId: string | null;
}): string {
  return scope.sessionId === null
    ? `user:${scope.userId}`
    : `session:${scope.sessionId}`;
}

/**
 * The per-minute limit on questions, kept per person and not per network
 * address: an office behind one address must not share it. It counts only the
 * questions the caller says were taken, so a refused call never uses up a
 * slot. It lives in memory, as the throttler it replaces did: it is a technical
 * brake on cost and a restart only forgets a minute. The business rule, the
 * daily cap, is counted from the stored questions.
 */
export class QuestionWindow {
  private readonly taken = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /**
   * Counts one question at `nowMs`, or says how long to wait. The check and
   * the count are one synchronous step, so two questions that arrive together
   * cannot both take the last slot.
   */
  take(key: string, nowMs: number): Take {
    const cutoff = nowMs - this.windowMs;
    const recent = (this.taken.get(key) ?? []).filter((at) => at > cutoff);
    const oldest = recent[0];
    if (recent.length >= this.limit && oldest !== undefined) {
      this.taken.set(key, recent);
      return {
        taken: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((oldest + this.windowMs - nowMs) / 1000),
        ),
      };
    }
    recent.push(nowMs);
    this.taken.set(key, recent);
    if (this.taken.size > SWEEP_ABOVE_KEYS) this.sweep(cutoff);
    return {
      taken: true,
      release: () => {
        this.give(key, nowMs);
      },
    };
  }

  /** A question that was not stored after all (another was still waiting) gives its slot back. */
  private give(key: string, at: number): void {
    const held = this.taken.get(key);
    if (held === undefined) return;
    const index = held.lastIndexOf(at);
    if (index !== -1) held.splice(index, 1);
  }

  private sweep(cutoff: number): void {
    for (const [key, held] of this.taken) {
      if (held.every((at) => at <= cutoff)) this.taken.delete(key);
    }
  }
}
