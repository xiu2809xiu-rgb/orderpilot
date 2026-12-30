import type { SiteUse } from "../redis/site-use.js";

const HOUR_MS = 60 * 60_000;

/** While nobody uses the site, a look that fails is tried again this often in an hour, the first one counted. */
export const LOOKS_AN_HOUR = 3;

/**
 * When a sweep looks at the database (ADR 0112): each time it is asked while
 * somebody uses the site, and otherwise once an hour.
 *
 * The live database goes to sleep when nothing has asked it for five minutes,
 * and only the hours it is awake are counted. So the look of a quiet hour is
 * the first one of that hour by the clock: every sweep takes the same minute,
 * and wakes the database once and not three times.
 */
export class SweepRhythm {
  private hour: number | null = null;
  /** What is left of this hour's looks. None after one that worked. */
  private left = LOOKS_AN_HOUR;

  constructor(private readonly use: Pick<SiteUse, "lately">) {}

  /** Runs the sweep if it is time for it. */
  async look(sweep: () => Promise<unknown>): Promise<void> {
    if (!(await this.isTime())) return;
    let worked = false;
    try {
      await sweep();
      worked = true;
    } finally {
      this.left = worked ? 0 : Math.max(0, this.left - 1);
    }
  }

  private async isTime(): Promise<boolean> {
    const hour = Math.floor(Date.now() / HOUR_MS);
    if (hour !== this.hour) {
      this.hour = hour;
      this.left = LOOKS_AN_HOUR;
    }
    return this.left > 0 || (await this.use.lately());
  }
}
