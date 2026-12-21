import { singaporeDayStart } from "@orderpilot/shared";

/** What the real provider has been used for since the Singapore day began. */
export interface DailyUsage {
  readonly calls: number;
  /** USD with four places, an estimate from the configured prices. */
  readonly costUsd: string;
}

export type DailyVerdict =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly limit: "calls" | "cost";
      readonly used: string;
      readonly max: string;
    };

const MICROS_PER_USD = 1_000_000n;

/** A dollar string such as "5.00" or "0.0412" in millionths of a dollar, or null when it is not one. */
export function parseMicros(text: string): bigint | null {
  const match = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(text);
  if (!match) return null;
  const whole = BigInt(match[1] ?? "0");
  const fraction = BigInt((match[2] ?? "").padEnd(6, "0"));
  return whole * MICROS_PER_USD + fraction;
}

/**
 * The daily ceiling on a real provider: a number of calls and an estimated
 * cost in USD, per Singapore day (ADR 0089). Pure: it is handed the usage and
 * decides. Both limits refuse at the limit, not past it, so a limit of 0
 * refuses everything. Cost is compared in millionths of a dollar, so no float
 * is involved. A cost that is not a number is treated as over the limit.
 */
export class AiDailyCeiling {
  private readonly costLimitMicros: bigint;

  constructor(
    private readonly callLimit: number,
    private readonly costLimitUsd: string,
  ) {
    const micros = parseMicros(costLimitUsd);
    if (!Number.isInteger(callLimit) || callLimit < 0 || micros === null) {
      throw new RangeError("The daily limits must be a count and dollars");
    }
    this.costLimitMicros = micros;
  }

  /** The start of the Singapore day that `nowMs` falls in. */
  static dayStart(nowMs: number): Date {
    return singaporeDayStart(new Date(nowMs));
  }

  check(usage: DailyUsage): DailyVerdict {
    if (usage.calls >= this.callLimit) {
      return {
        ok: false,
        limit: "calls",
        used: String(usage.calls),
        max: String(this.callLimit),
      };
    }
    const used = parseMicros(usage.costUsd);
    if (used === null || used >= this.costLimitMicros) {
      return {
        ok: false,
        limit: "cost",
        used: usage.costUsd,
        max: this.costLimitUsd,
      };
    }
    return { ok: true };
  }
}
