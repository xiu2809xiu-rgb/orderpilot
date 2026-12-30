import type { AiUsageToday } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { SPARK_QUESTIONS } from "./questions/index.js";
import {
  costOf,
  costWords,
  expectedUse,
  noRoomToday,
  ON_THE_MOCK,
  spentWords,
} from "./run-cost.js";

const today = (its: Partial<AiUsageToday> = {}): AiUsageToday => ({
  day: "2026-12-30",
  mock: false,
  readable: true,
  calls: 10,
  callLimit: 200,
  costUsd: "0.5000",
  costLimitUsd: "5.00",
  costEstimated: true,
  priceInputUsdPerMtok: "0.5",
  priceOutputUsdPerMtok: "3",
  ...its,
});
const whole = expectedUse(SPARK_QUESTIONS.length);
const free = { priceInputUsdPerMtok: "0", priceOutputUsdPerMtok: "0" };

describe("what a run may take", () => {
  it("is more than the mock took, and a part takes its share", () => {
    expect(whole.calls).toBe(ON_THE_MOCK.calls);
    expect(whole.inputTokens).toBeGreaterThan(ON_THE_MOCK.inputTokens);
    expect(whole.outputTokens).toBeGreaterThan(1000 * whole.calls);
    const one = expectedUse(1);
    expect(one.calls).toBe(2);
    expect(one.inputTokens).toBeLessThan(whole.inputTokens / 30);
  });

  it("costs what its tokens cost at the app's own prices", () => {
    const use = { calls: 1, inputTokens: 2_000_000, outputTokens: 100_000 };
    expect(costOf(use, today())).toBeCloseTo(1.3);
    expect(costOf(use, free)).toBe(0);
  });
});

describe("before a run starts", () => {
  it("says the calls, the tokens, the dollars and what today has used", () => {
    const words = costWords(
      { calls: 36, inputTokens: 2_000_000, outputTokens: 100_000 },
      today(),
    );
    expect(words).toEqual([
      "It takes about 36 AI calls and 2,100,000 tokens, and may cost about USD 1.30.",
      "Today the app has used 10 of 200 calls and USD 0.50 of USD 5.00.",
    ]);
  });

  it("does not call a run free only because the app has no prices", () => {
    const use = { calls: 36, inputTokens: 200_000, outputTokens: 54_000 };
    expect(costWords(use, today(free))).toEqual([
      "It takes about 36 AI calls and 254,000 tokens.",
      "The app has no prices, so it counts no cost. Unless the model is free, set AI_PRICE_INPUT_USD_PER_MTOK and AI_PRICE_OUTPUT_USD_PER_MTOK first.",
      "Today the app has used 10 of 200 calls.",
    ]);
    // One price is enough to count with.
    for (const none of [
      { priceInputUsdPerMtok: "0" },
      { priceOutputUsdPerMtok: "0" },
    ]) {
      expect(costWords(use, today(none)).join(" ")).toContain("may cost about");
    }
  });

  it("finds no room when today's calls, dollars or records do not allow it", () => {
    expect(noRoomToday(whole, today())).toBeNull();
    expect(noRoomToday(whole, today({ calls: 200 - whole.calls }))).toBeNull();
    expect(noRoomToday(whole, today({ calls: 201 - whole.calls }))).toContain(
      "AI_DAILY_CALL_LIMIT",
    );
    expect(noRoomToday(whole, today({ callLimit: 0, calls: 0 }))).toContain(
      "may still make 0 AI calls",
    );
    const halfADollar = { calls: 1, inputTokens: 1_000_000, outputTokens: 0 };
    expect(noRoomToday(halfADollar, today({ costUsd: "4.5000" }))).toBeNull();
    expect(noRoomToday(halfADollar, today({ costUsd: "4.5100" }))).toContain(
      "may still spend USD 0.49 on AI today, and this may cost about USD 0.50",
    );
    expect(noRoomToday(whole, today({ costUsd: "4.9900" }))).toContain(
      "AI_DAILY_COST_LIMIT_USD",
    );
    expect(noRoomToday(whole, today({ costUsd: "9.0000" }))).toContain(
      "may still spend USD 0.00",
    );
    expect(
      noRoomToday(whole, today({ ...free, costUsd: "4.9900" })),
    ).toBeNull();
    expect(noRoomToday(whole, today({ readable: false }))).toContain(
      "cannot read",
    );
  });
});

describe("after a run", () => {
  it("says what the app counted meanwhile", () => {
    const after = today({ calls: 46, costUsd: "0.7345" });
    expect(spentWords(today(), after)).toBe("36 AI calls, USD 0.2345");
    expect(spentWords(today(free), today({ ...free, calls: 46 }))).toBe(
      "36 AI calls, and no cost counted because the app has no prices",
    );
  });

  it("says nothing when midnight came in between, or the records cannot be read", () => {
    expect(spentWords(today(), today({ day: "2026-12-31" }))).toBeNull();
    expect(spentWords(today(), today({ readable: false }))).toBeNull();
  });
});
