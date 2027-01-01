import type { AiUsageToday } from "@orderpilot/shared";
import { SPARK_QUESTIONS } from "./questions/index.js";

// What a run against a real AI may cost, said before it starts. Nobody knows
// how much a model will look up and write, so this is an estimate. What holds
// is the app's own limit for the day, which refuses a call once it is reached.

/**
 * What the app counted for a whole run on the Mock AI. A call is one answer,
 * with everything that Spark looked up for it, or one reading of an upload. The
 * run in CI fails when these no longer hold.
 */
export const ON_THE_MOCK = { calls: 52, inputTokens: 200_000 } as const;

/** A real model looks more up than the mock, and its tokens are shorter than the mock's four letters. */
const TIMES_THE_INPUT = 2;
/** What a model writes for one answer, with what it thinks before that. */
const OUTPUT_TOKENS_A_CALL = 1500;

export interface ExpectedUse {
  readonly calls: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
}

/** What asking so many of the questions is likely to take. */
export function expectedUse(questions: number): ExpectedUse {
  const share = questions / SPARK_QUESTIONS.length;
  const calls = Math.ceil(ON_THE_MOCK.calls * share);
  return {
    calls,
    inputTokens: Math.ceil(ON_THE_MOCK.inputTokens * share * TIMES_THE_INPUT),
    outputTokens: calls * OUTPUT_TOKENS_A_CALL,
  };
}

type Prices = Pick<
  AiUsageToday,
  "priceInputUsdPerMtok" | "priceOutputUsdPerMtok"
>;

const pricesAreSet = (prices: Prices): boolean =>
  Number(prices.priceInputUsdPerMtok) > 0 ||
  Number(prices.priceOutputUsdPerMtok) > 0;

/** In US dollars, at the prices the app is set to. */
export const costOf = (use: ExpectedUse, prices: Prices): number =>
  (use.inputTokens * Number(prices.priceInputUsdPerMtok) +
    use.outputTokens * Number(prices.priceOutputUsdPerMtok)) /
  1_000_000;

const dollars = (usd: number): string => `USD ${usd.toFixed(2)}`;

/** Why a run would end before its last question, or null when today's limits leave room for it. */
export function noRoomToday(
  use: ExpectedUse,
  today: AiUsageToday,
): string | null {
  if (!today.readable) {
    return "The app cannot read what it has used today, so it refuses every call to a real AI.";
  }
  const calls = today.callLimit - today.calls;
  if (calls < use.calls) {
    return `The app may still make ${String(calls)} AI calls today, and this takes about ${String(use.calls)}. AI_DAILY_CALL_LIMIT sets the limit.`;
  }
  const left = Number(today.costLimitUsd) - Number(today.costUsd);
  const cost = costOf(use, today);
  if (left < cost) {
    return `The app may still spend ${dollars(Math.max(0, left))} on AI today, and this may cost about ${dollars(cost)}. AI_DAILY_COST_LIMIT_USD sets the limit.`;
  }
  return null;
}

/** What a person is told before they say yes. */
export function costWords(use: ExpectedUse, today: AiUsageToday): string[] {
  const tokens = (use.inputTokens + use.outputTokens).toLocaleString("en-US");
  const used = `Today the app has used ${String(today.calls)} of ${String(today.callLimit)} calls`;
  if (!pricesAreSet(today)) {
    return [
      `It takes about ${String(use.calls)} AI calls and ${tokens} tokens.`,
      "The app has no prices, so it counts no cost. Unless the model is free, set AI_PRICE_INPUT_USD_PER_MTOK and AI_PRICE_OUTPUT_USD_PER_MTOK first.",
      `${used}.`,
    ];
  }
  return [
    `It takes about ${String(use.calls)} AI calls and ${tokens} tokens, and may cost about ${dollars(costOf(use, today))}.`,
    `${used} and ${dollars(Number(today.costUsd))} of ${dollars(Number(today.costLimitUsd))}.`,
  ];
}

/** What the app counted while the run went on, or null when its day turned over in between. */
export function spentWords(
  before: AiUsageToday,
  after: AiUsageToday,
): string | null {
  if (before.day !== after.day || !after.readable) return null;
  const calls = String(after.calls - before.calls);
  const cost = Number(after.costUsd) - Number(before.costUsd);
  return pricesAreSet(after)
    ? `${calls} AI calls, USD ${cost.toFixed(4)}`
    : `${calls} AI calls, and no cost counted because the app has no prices`;
}
