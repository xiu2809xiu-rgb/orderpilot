import { Inject, Injectable } from "@nestjs/common";
import { recordDay, type AiUsageToday } from "@orderpilot/shared";
import { AppConfig } from "../../config/app-config.js";
import { AiDailyUsageReader } from "./ai-daily-usage.reader.js";
import { AI_RUNTIME } from "./llm-gateway.js";
import { LlmProvider } from "./domain/llm-provider.js";
import type { AiRuntime } from "./domain/ai-runtime.js";

/**
 * Today's use of the real provider against the two limits, for the System
 * admin's view. It reads through the same reader the gateway checks with, so
 * the view and the refusal cannot disagree. A store that cannot be read is an
 * answer (`readable: false`), not a failed request: the gateway is refusing
 * real calls at that moment, and the view says so.
 */
@Injectable()
export class AiUsageTodayService {
  constructor(
    @Inject(LlmProvider) private readonly provider: Pick<LlmProvider, "mock">,
    @Inject(AiDailyUsageReader)
    private readonly reader: Pick<AiDailyUsageReader, "today">,
    @Inject(AppConfig) private readonly settings: AppConfig,
    @Inject(AI_RUNTIME) private readonly runtime: AiRuntime,
  ) {}

  async today(): Promise<AiUsageToday> {
    const { ai } = this.settings;
    const nowMs = this.runtime.now();
    const day = dayText(nowMs);
    const base = {
      day,
      mock: this.provider.mock,
      callLimit: ai.dailyCallLimit,
      costLimitUsd: twoPlaces(ai.dailyCostLimitUsd),
      costEstimated: pricesAreSet(ai),
      priceInputUsdPerMtok: ai.priceInputUsdPerMtok,
      priceOutputUsdPerMtok: ai.priceOutputUsdPerMtok,
    };
    if (this.provider.mock) {
      return { ...base, readable: true, calls: 0, costUsd: "0.0000" };
    }
    try {
      const usage = await this.reader.today(nowMs);
      return {
        ...base,
        readable: true,
        calls: usage.calls,
        costUsd: usage.costUsd,
      };
    } catch {
      return { ...base, readable: false, calls: 0, costUsd: "0.0000" };
    }
  }
}

/** The Singapore day as YYYY-MM-DD, from the same helper that numbers records. */
function dayText(nowMs: number): string {
  const d = recordDay(new Date(nowMs));
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
}

function twoPlaces(dollars: string): string {
  const [whole = "0", fraction = ""] = dollars.split(".");
  return `${whole}.${fraction.padEnd(2, "0")}`;
}

function pricesAreSet(ai: AppConfig["ai"]): boolean {
  const prices = [
    ai.priceInputUsdPerMtok,
    ai.priceOutputUsdPerMtok,
    ai.visionPrices?.inputUsdPerMtok ?? "0",
    ai.visionPrices?.outputUsdPerMtok ?? "0",
  ];
  return prices.some((price) => Number(price) > 0);
}
