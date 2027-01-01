// How long the stock of an item lasts (ADR 0138): what the API says about it,
// and the two sums behind it. They are here because the sample data keeps the
// same figures for its SPRs, and two sums of its own would round differently.

import { z } from "zod";
import { decimalStringSchema } from "./money.js";

/** The full months before the one that runs from which the run rate is taken. */
export const RUN_RATE_MONTHS = 3;

/**
 * Whether anybody can say how long the stock lasts, and if not, why.
 *
 * - `lasts`: so many months, at the pace of the last three full months.
 * - `out`: none is left of an item that sells.
 * - `unsold`: it sold nothing in those months.
 * - `new`: its first sale was in those months, so they say too little.
 * - `unread`: what it sold could not be read.
 */
export const STOCK_COVER_STATES = [
  "lasts",
  "out",
  "unsold",
  "new",
  "unread",
] as const;
export const stockCoverStateSchema = z.enum(STOCK_COVER_STATES);
export type StockCoverState = z.infer<typeof stockCoverStateSchema>;

/**
 * What the list of items can be narrowed to, by the figure as it is shown: less
 * than one month, one to three, more than three, and no figure at all.
 */
export const STOCK_COVER_BANDS = [
  "under-1",
  "1-to-3",
  "over-3",
  "unknown",
] as const;
export const stockCoverBandSchema = z.enum(STOCK_COVER_BANDS);
export type StockCoverBand = z.infer<typeof stockCoverBandSchema>;

/** What one row of the list of items says about it. */
export const stockCoverSummarySchema = z.object({
  state: stockCoverStateSchema,
  /** How many months the stock on hand lasts. 0.0 when none is left, and null when nobody can say. */
  monthsOfCover: decimalStringSchema.nullable(),
});
export type StockCoverSummary = z.infer<typeof stockCoverSummarySchema>;

/** All that is known about it. No price and no cost, so nothing in it is masked. */
export const stockCoverSchema = stockCoverSummarySchema.extend({
  /** Units sold in the last three full months. Null when that could not be read. */
  sold3m: decimalStringSchema.nullable(),
  /** Units sold a month: `sold3m` by three. Null when that could not be read. */
  runRate3m: decimalStringSchema.nullable(),
  /** The last day with stock at that pace. Null when nobody can say, when none is left, and past ten years. */
  runsOutOn: z.iso.date().nullable(),
  /** The month of its first sale, as `2026-11`, while the item is new. */
  firstSoldIn: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .nullable(),
});
export type StockCoverFacts = z.infer<typeof stockCoverSchema>;

/** One decimal, a half rounded up. Divided once, so that two callers never round apart. */
const toOneDecimal = (amount: number, by: number): string =>
  (Math.round((amount * 10) / by) / 10).toFixed(1);

/** Units sold a month, from what was sold in the last three full months. */
export const runRateOf = (sold3m: string): string =>
  toOneDecimal(Number(sold3m), RUN_RATE_MONTHS);

/** How many months the stock on hand lasts at that pace. Ask only when something was sold. */
export function monthsOfCoverOf(onHand: string, sold3m: string): string {
  const sold = Number(sold3m);
  if (!(sold > 0))
    throw new RangeError("Nothing was sold, so there is no pace");
  return toOneDecimal(Number(onHand) * RUN_RATE_MONTHS, sold);
}

/** The months of cover that go with a state: none is left, so many, or null when nobody can say. */
export function monthsOfCoverIn(
  state: StockCoverState,
  onHand: string,
  sold3m: string | null,
): string | null {
  if (state === "out") return "0.0";
  return state === "lasts" && sold3m !== null
    ? monthsOfCoverOf(onHand, sold3m)
    : null;
}
