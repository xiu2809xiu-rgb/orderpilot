import type { DocumentRefusal } from "@orderpilot/shared";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface UploadLimits {
  readonly perHour: number;
  readonly perDay: number;
}

/** What a scope has stored in each window, for the judgement. */
export interface UploadCounts {
  readonly lastHour: number;
  readonly lastDay: number;
}

export type AllowanceJudgement =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: Extract<DocumentRefusal, "rate_limited">;
      /** Which window is full. The hour is judged first: it is the one that opens sooner. */
      readonly window: "hour" | "day";
    };

/**
 * How many documents a scope may store in a rolling hour and a rolling day.
 * The count is of stored uploads: a refused file and a duplicate that stored
 * nothing do not count. A row exactly one window old no longer counts, so
 * `windowStart` is the exclusive start.
 */
export class DocumentUploadAllowance {
  constructor(private readonly limits: UploadLimits) {}

  hourStart(now: Date): Date {
    return new Date(now.getTime() - HOUR_MS);
  }

  dayStart(now: Date): Date {
    return new Date(now.getTime() - DAY_MS);
  }

  judge(used: UploadCounts): AllowanceJudgement {
    if (used.lastHour >= this.limits.perHour) {
      return { ok: false, code: "rate_limited", window: "hour" };
    }
    if (used.lastDay >= this.limits.perDay) {
      return { ok: false, code: "rate_limited", window: "day" };
    }
    return { ok: true };
  }

  limitOf(window: "hour" | "day"): number {
    return window === "hour" ? this.limits.perHour : this.limits.perDay;
  }

  /**
   * Seconds until the oldest row that counts leaves the window, which is when
   * one more upload is allowed. At least 1: a header of 0 would say "retry now".
   */
  retryAfterSeconds(
    window: "hour" | "day",
    oldestCounted: Date,
    now: Date,
  ): number {
    const length = window === "hour" ? HOUR_MS : DAY_MS;
    const opensAt = oldestCounted.getTime() + length;
    return Math.max(1, Math.ceil((opensAt - now.getTime()) / 1000));
  }
}
