import { Inject, Injectable } from "@nestjs/common";
import { AiDailyCeiling } from "./domain/ai-daily-ceiling.js";
import { AiUsageRecordRepository } from "./ai-usage-record.repository.js";

/** The real provider's use since midnight Singapore time, and when that midnight was. */
export interface DailyUsageToday {
  readonly dayStart: Date;
  readonly calls: number;
  readonly costUsd: string;
}

/**
 * The one definition of "today's use", shared by the gateway's check and the
 * System admin's view, so the two can never disagree. It throws when the rows
 * cannot be read: the gateway turns that into a refusal.
 */
@Injectable()
export class AiDailyUsageReader {
  constructor(
    @Inject(AiUsageRecordRepository)
    private readonly records: Pick<AiUsageRecordRepository, "usageSince">,
  ) {}

  async today(nowMs: number): Promise<DailyUsageToday> {
    const dayStart = AiDailyCeiling.dayStart(nowMs);
    return { dayStart, ...(await this.records.usageSince(dayStart)) };
  }
}
