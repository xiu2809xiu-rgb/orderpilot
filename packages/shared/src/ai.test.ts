import { describe, expect, it } from "vitest";
import {
  AI_PROVIDER_SETTINGS,
  aiProbeInputSchema,
  aiProbeResponseSchema,
  aiUsageTodayResponseSchema,
  aiUsageTodaySchema,
  aiProviderSettingSchema,
  aiStatusResponseSchema,
  aiStatusSchema,
} from "./index.js";

const status = {
  provider: "mock",
  kind: "mock",
  model: "mock-llm-1",
  mock: true,
} as const;

const probe = {
  provider: "groq",
  kind: "openai-compatible",
  model: "synthetic-model",
  mock: false,
  outcome: "error",
  reasonCode: "provider-http-429",
  latencyMs: 412,
  inputTokens: 18,
  outputTokens: 0,
  attempts: 1,
} as const;

describe("the AI provider setting", () => {
  it("names the six values of AI_PROVIDER", () => {
    expect([...AI_PROVIDER_SETTINGS]).toEqual([
      "mock",
      "gemini",
      "groq",
      "openai-compatible",
      "bedrock",
      "anthropic",
    ]);
  });

  it("refuses a name nobody planned", () => {
    expect(aiProviderSettingSchema.safeParse("claude").success).toBe(false);
  });
});

describe("the AI status", () => {
  it("accepts a status and wraps it in an envelope", () => {
    expect(aiStatusSchema.safeParse(status).success).toBe(true);
    expect(aiStatusResponseSchema.safeParse({ data: status }).success).toBe(
      true,
    );
  });

  it("takes the kind of the data-to-AI policy, not a setting name", () => {
    expect(aiStatusSchema.safeParse({ ...status, kind: "groq" }).success).toBe(
      false,
    );
  });

  it("refuses an empty model", () => {
    expect(aiStatusSchema.safeParse({ ...status, model: "" }).success).toBe(
      false,
    );
  });
});

describe("the AI probe", () => {
  it("takes the two modes and nothing else", () => {
    expect(aiProbeInputSchema.safeParse({ mode: "text" }).success).toBe(true);
    expect(aiProbeInputSchema.safeParse({ mode: "structured" }).success).toBe(
      true,
    );
    expect(aiProbeInputSchema.safeParse({ mode: "vision" }).success).toBe(
      false,
    );
    expect(aiProbeInputSchema.safeParse({}).success).toBe(false);
  });

  it("refuses free text, which would turn the probe into a relay", () => {
    expect(
      aiProbeInputSchema.safeParse({ mode: "text", prompt: "hello" }).success,
    ).toBe(false);
  });

  it("accepts a failed call as a result, with a code and no message", () => {
    expect(aiProbeResponseSchema.safeParse({ data: probe }).success).toBe(true);
    expect(
      aiProbeResponseSchema.safeParse({
        data: { ...probe, outcome: "ok", reasonCode: null },
      }).success,
    ).toBe(true);
  });

  it("takes null token and attempt figures for a call that did not succeed", () => {
    expect(
      aiProbeResponseSchema.safeParse({
        data: {
          ...probe,
          outcome: "error",
          reasonCode: "provider-http-401",
          inputTokens: null,
          outputTokens: null,
          attempts: null,
        },
      }).success,
    ).toBe(true);
  });

  it("refuses an outcome outside the usage statuses", () => {
    expect(
      aiProbeResponseSchema.safeParse({ data: { ...probe, outcome: "failed" } })
        .success,
    ).toBe(false);
  });

  it("refuses negative figures", () => {
    expect(
      aiProbeResponseSchema.safeParse({ data: { ...probe, latencyMs: -1 } })
        .success,
    ).toBe(false);
  });
});

describe("today's AI use", () => {
  const today = {
    day: "2026-12-17",
    mock: false,
    readable: true,
    calls: 12,
    callLimit: 200,
    costUsd: "0.4100",
    costLimitUsd: "5.00",
    costEstimated: true,
    priceInputUsdPerMtok: "0.15",
    priceOutputUsdPerMtok: "0.6",
  };

  it("carries the day, the figures and their limits", () => {
    expect(aiUsageTodayResponseSchema.safeParse({ data: today }).success).toBe(
      true,
    );
  });

  it("refuses a price that is no plain number", () => {
    for (const price of ["", "-1", "0,15", "cheap", "1e3"]) {
      expect(
        aiUsageTodaySchema.safeParse({ ...today, priceInputUsdPerMtok: price })
          .success,
        price,
      ).toBe(false);
    }
  });

  it("refuses a negative count and a cost that is not dollars", () => {
    expect(aiUsageTodaySchema.safeParse({ ...today, calls: -1 }).success).toBe(
      false,
    );
    expect(
      aiUsageTodaySchema.safeParse({ ...today, costUsd: "abc" }).success,
    ).toBe(false);
  });
});
