import {
  RUN_RATE_MONTHS,
  compareDecimal,
  monthsOfCoverOf,
  runRateOf,
  sumDecimal,
  type StockCoverBand,
  type StockCoverFacts,
  type StockCoverState,
  type StockCoverSummary,
} from "@orderpilot/shared";
import type { MasterDataItemSales } from "./master-data-reader.js";

const DAY_MS = 86_400_000;
/** Ten years. A day further off says nothing, and far enough off a date has no name. */
const FURTHEST_DAY = 3_650;

const startOf = (month: string): number =>
  Date.parse(`${month}-01T00:00:00.000Z`);

/** The month so many months before the one that `today` is in, as `2026-10`. */
function monthBefore(today: string, back: number): string {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  return new Date(Date.UTC(year, month - back, 1)).toISOString().slice(0, 7);
}

/**
 * The full months before the one that `today` is in, the oldest first. The
 * month that runs is left out: its sales are not all in, so it would make every
 * run rate too low and every stock last too long.
 */
export function lastFullMonths(today: string): readonly string[] {
  return Array.from({ length: RUN_RATE_MONTHS }, (_, at) =>
    monthBefore(today, RUN_RATE_MONTHS - at),
  );
}

/**
 * How long the stock of one item lasts: what is on hand, at the pace of the
 * last three full months (A-17, ADR 0138). When nobody can say, it says why and
 * gives no figure. What is on order is not in it, because it is not there yet,
 * and it never says what to do.
 */
export class StockCover {
  /** The first of the months that the pace is taken from. */
  private readonly from: string;
  private readonly sold3m: string | null;
  readonly state: StockCoverState;

  constructor(
    private readonly onHand: string,
    /** What the item sold in `lastFullMonths(today)`, or null when that could not be read. */
    private readonly sales: MasterDataItemSales | null,
    /** The day it is in Singapore, as `2027-01-01`. */
    private readonly today: string,
  ) {
    this.from = monthBefore(today, RUN_RATE_MONTHS);
    this.sold3m = sales && sumDecimal(sales.units);
    this.state = this.stateOf();
  }

  private stateOf(): StockCoverState {
    if (this.sales === null || this.sold3m === null) return "unread";
    if (compareDecimal(this.sold3m, "0") <= 0) return "unsold";
    // Before "new": that none is left is certain, however long it has sold.
    if (compareDecimal(this.onHand, "0") <= 0) return "out";
    const { firstSoldIn } = this.sales;
    return firstSoldIn !== null && firstSoldIn >= this.from ? "new" : "lasts";
  }

  get monthsOfCover(): string | null {
    const { state, sold3m } = this;
    if (state === "out") return "0.0";
    return state === "lasts" && sold3m !== null
      ? monthsOfCoverOf(this.onHand, sold3m)
      : null;
  }

  /** The days that the stock lasts, not rounded. What the list is sorted by, and null without a figure. */
  get daysLeft(): number | null {
    const { state, sold3m } = this;
    if (state === "out") return 0;
    if (state !== "lasts" || sold3m === null) return null;
    const days =
      (startOf(monthBefore(this.today, 0)) - startOf(this.from)) / DAY_MS;
    return (Number(this.onHand) * days) / Number(sold3m);
  }

  /**
   * The last day on which there is stock. Today is the first of those days, so
   * a stock of one day ends today and one of a day and a bit tomorrow.
   */
  private get runsOutOn(): string | null {
    const { daysLeft, state } = this;
    if (state !== "lasts" || daysLeft === null || daysLeft > FURTHEST_DAY)
      return null;
    const today = Date.parse(`${this.today}T00:00:00.000Z`);
    const further = Math.max(0, Math.ceil(daysLeft) - 1);
    return new Date(today + further * DAY_MS).toISOString().slice(0, 10);
  }

  /** By the figure as it is shown, so that a list never holds a row that looks out of place. */
  get band(): StockCoverBand {
    const { monthsOfCover } = this;
    if (monthsOfCover === null) return "unknown";
    if (compareDecimal(monthsOfCover, "1") < 0) return "under-1";
    return compareDecimal(monthsOfCover, "3") > 0 ? "over-3" : "1-to-3";
  }

  summary(): StockCoverSummary {
    return { state: this.state, monthsOfCover: this.monthsOfCover };
  }

  facts(): StockCoverFacts {
    const { state, sold3m } = this;
    return {
      ...this.summary(),
      sold3m,
      runRate3m: sold3m === null ? null : runRateOf(sold3m),
      runsOutOn: this.runsOutOn,
      firstSoldIn: state === "new" ? (this.sales?.firstSoldIn ?? null) : null,
    };
  }
}
