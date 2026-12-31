import { SINGAPORE_OFFSET_MS } from "@orderpilot/shared";

/** A stretch of time: from its first moment to just before `to`. */
export interface Period {
  readonly from: Date;
  readonly to: Date;
}

/** A month as Singapore has it, from "2026-12": it begins at 16:00 UTC on the day before. */
export function singaporeMonth(month: string): Period {
  const [year = 0, number = 0] = month.split("-").map(Number);
  const startOf = (months: number) =>
    new Date(Date.UTC(year, months, 1) - SINGAPORE_OFFSET_MS);
  return { from: startOf(number - 1), to: startOf(number) };
}

export function isWithin({ from, to }: Period, moment: Date): boolean {
  return moment >= from && moment < to;
}
