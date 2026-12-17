import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  ScriptedProvider,
  answer,
  harness,
} from "../../../test/support/gateway-harness.js";
import type { AiCallContext } from "./domain/ai-call-context.js";
import { AiDailyLimitError } from "./domain/ai-errors.js";
import { mockText } from "./providers/mock-scripts.js";

const context: AiCallContext = {
  feature: "unit-feature",
  promptVersion: "v3",
  classification: "internal",
  origin: "synthetic",
  actor: { userId: "0190a1b2-0000-7000-8000-000000000001", role: "SUPPORT" },
  traceId: "trace-limit",
  documentId: "doc-1",
};
const input = {
  instructions: "Go.",
  messages: [{ role: "user" as const, text: "q" }],
};

const atCalls = { calls: 100, costUsd: "0.0000" };
const atCost = { calls: 3, costUsd: "5.0000" };

async function readAll<T>(events: AsyncIterable<T>): Promise<T[]> {
  const seen: T[] = [];
  for await (const event of events) seen.push(event);
  return seen;
}

describe("the gateway: the daily limit", () => {
  it("refuses a text call over the call limit before any provider request", async () => {
    const provider = new ScriptedProvider([answer("never")]);
    const h = harness({ provider, daily: atCalls });
    const failure: unknown = await h.gateway
      .generateText(context, input)
      .catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(AiDailyLimitError);
    expect(failure).toMatchObject({
      code: "RATE_LIMITED",
      reasonCode: "daily-call-limit",
    });
    expect(provider.requests).toHaveLength(0);
  });

  it("refuses an object call over the cost limit", async () => {
    const provider = new ScriptedProvider([answer("{}")]);
    const h = harness({ provider, daily: atCost });
    await expect(
      h.gateway.generateObject(context, { ...input, schema: z.object({}) }),
    ).rejects.toMatchObject({ reasonCode: "daily-cost-limit" });
    expect(provider.requests).toHaveLength(0);
  });

  it("refuses a stream before its first chunk", async () => {
    const provider = new ScriptedProvider([answer("never")]);
    const h = harness({ provider, daily: atCalls });
    const events: unknown[] = [];
    await expect(
      (async () => {
        for await (const event of h.gateway.streamText(context, input)) {
          events.push(event);
        }
      })(),
    ).rejects.toBeInstanceOf(AiDailyLimitError);
    expect(events).toHaveLength(0);
    expect(provider.requests).toHaveLength(0);
  });

  it("refuses at exactly the limit and lets one below it through", async () => {
    const below = harness({
      provider: new ScriptedProvider([answer("fine")]),
      daily: { calls: 99, costUsd: "4.9999" },
    });
    await expect(
      below.gateway.generateText(context, input),
    ).resolves.toMatchObject({ text: "fine" });
    const at = harness({
      provider: new ScriptedProvider([answer("never")]),
      daily: { calls: 100, costUsd: "0.0000" },
    });
    await expect(
      at.gateway.generateText(context, input),
    ).rejects.toBeInstanceOf(AiDailyLimitError);
  });

  it("records one refused usage row with attempts 0 and the reason code", async () => {
    const h = harness({
      provider: new ScriptedProvider([answer("never")]),
      daily: atCalls,
    });
    await h.gateway.generateText(context, input).catch(() => undefined);
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]).toMatchObject({
      status: "refused",
      reasonCode: "daily-call-limit",
      attempts: 0,
      inputTokens: 0,
      outputTokens: 0,
    });
  });

  it("audits the refusal once with the limit, used and max, and puts no figure in the error", async () => {
    const h = harness({
      provider: new ScriptedProvider([answer("never")]),
      daily: atCost,
    });
    const failure = (await h.gateway
      .generateText(context, input)
      .catch((e: unknown) => e)) as AiDailyLimitError;
    expect(h.limitRefusals).toHaveLength(1);
    expect(h.limitRefusals[0]).toMatchObject({
      provider: "groq",
      reasonCode: "daily-cost-limit",
      limit: "cost",
      used: "5.0000",
      max: "5.00",
    });
    expect(failure.details).toBeNull();
    expect(failure.message).not.toMatch(/\d/);
  });

  it("never limits the mock, and never reads the day's use for it", async () => {
    const h = harness({
      daily: atCalls,
      limits: { dailyCallLimit: 0, dailyCostLimitUsd: "0.00" },
    });
    h.scripts.register("unit-feature", () => mockText("hello"));
    await expect(h.gateway.generateText(context, input)).resolves.toMatchObject(
      {
        text: "hello",
      },
    );
    expect(h.dailyReads).toHaveLength(0);
    expect(h.limitRefusals).toHaveLength(0);
  });

  it("refuses everything when the call limit is 0", async () => {
    const h = harness({
      provider: new ScriptedProvider([answer("never")]),
      limits: { dailyCallLimit: 0 },
    });
    await expect(h.gateway.generateText(context, input)).rejects.toMatchObject({
      reasonCode: "daily-call-limit",
    });
  });

  it("refuses when today's usage cannot be read", async () => {
    const provider = new ScriptedProvider([answer("never")]);
    const h = harness({ provider, daily: "unreadable" });
    const failure: unknown = await h.gateway
      .generateText(context, input)
      .catch((e: unknown) => e);
    expect(failure).toMatchObject({
      reasonCode: "daily-usage-unreadable",
      message:
        "The AI service is paused because today's usage could not be checked.",
    });
    expect(provider.requests).toHaveLength(0);
    expect(h.limitRefusals[0]).toMatchObject({
      reasonCode: "daily-usage-unreadable",
      limit: "usage",
      used: null,
      max: null,
    });
    expect(h.rows[0]).toMatchObject({
      status: "refused",
      reasonCode: "daily-usage-unreadable",
    });
  });

  it("stays refused when the audit write fails", async () => {
    const provider = new ScriptedProvider([answer("never")]);
    const h = harness({ provider, daily: atCalls, limitAuditFails: true });
    await expect(h.gateway.generateText(context, input)).rejects.toBeInstanceOf(
      AiDailyLimitError,
    );
    expect(provider.requests).toHaveLength(0);
  });

  it("checks the daily limit after the destination check", async () => {
    const h = harness({
      provider: new ScriptedProvider([answer("never")]),
      daily: atCalls,
      decision: { allowed: false, rule: "synthetic-data-only", reason: "no" },
    });
    await h.gateway.generateText(context, input).catch(() => undefined);
    expect(h.dailyReads).toHaveLength(0);
    expect(h.destinationRefusals).toHaveLength(1);
    expect(h.limitRefusals).toHaveLength(0);
  });

  it("lets a call through under both limits and records it", async () => {
    const h = harness({
      provider: new ScriptedProvider([answer("fine")]),
      daily: { calls: 5, costUsd: "0.5000" },
    });
    await expect(h.gateway.generateText(context, input)).resolves.toMatchObject(
      {
        text: "fine",
      },
    );
    expect(h.dailyReads).toHaveLength(1);
    expect(h.rows[0]).toMatchObject({ status: "ok" });
  });

  it("asks once for a stream and once for a text call, from the runtime's clock", async () => {
    const h = harness({
      provider: new ScriptedProvider([answer("ab"), answer("cd")]),
    });
    await h.gateway.generateText(context, input);
    await readAll(h.gateway.streamText(context, input));
    expect(h.dailyReads).toHaveLength(2);
    expect(h.dailyReads[0]).toBeGreaterThan(0);
  });
});
