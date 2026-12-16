import { describe, expect, it } from "vitest";
import { baseEnv } from "../../../../test/support/base-env.js";
import { harness } from "../../../../test/support/gateway-harness.js";
import { AppConfig } from "../../../config/app-config.js";
import { decideAiDestination } from "../../governance/domain/ai-destination-policy.js";
import type { AiCallContext } from "../domain/ai-call-context.js";
import { AiDestinationRefusedError } from "../domain/ai-errors.js";
import { AnthropicLlmProvider } from "./anthropic-llm-provider.js";

// Claude behind the real gateway: the destination rule of area 4 and the usage
// record, with only the SDK's fetch replaced.

const KEY = "sk-ant-gateway-marker-2d81";

const context: AiCallContext = {
  feature: "unit-feature",
  promptVersion: "v1",
  classification: "internal",
  origin: "synthetic",
  actor: { userId: "0190a1b2-0000-7000-8000-000000000001", role: "SUPPORT" },
  traceId: "trace-claude",
  documentId: "doc-1",
};

function claude(requests: string[]): AnthropicLlmProvider {
  const settings = AppConfig.fromEnv(
    baseEnv({
      AI_PROVIDER: "anthropic",
      ANTHROPIC_API_KEY: KEY,
      AI_MODEL: "claude-opus-5-5",
    }),
  ).ai;
  return new AnthropicLlmProvider(settings, {
    fetch: () => {
      requests.push("sent");
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: "msg_1",
            type: "message",
            role: "assistant",
            model: "claude-opus-5-5",
            content: [{ type: "text", text: "Hi." }],
            stop_reason: "end_turn",
            stop_sequence: null,
            usage: { input_tokens: 31, output_tokens: 8 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    },
  });
}

const input = {
  instructions: "Go.",
  messages: [{ role: "user", text: "q" }],
} as const;

describe("Claude behind the gateway", () => {
  it("asks the policy about the anthropic kind, and records the tokens of the answer", async () => {
    const sent: string[] = [];
    const h = harness({ provider: claude(sent) });

    const result = await h.gateway.generateText(context, input);

    expect(h.decisions).toEqual([
      {
        provider: "anthropic",
        classification: "internal",
        origin: "synthetic",
      },
    ]);
    expect(result.text).toBe("Hi.");
    expect(h.rows[0]).toMatchObject({
      provider: "anthropic",
      mock: false,
      status: "ok",
      inputTokens: 31,
      outputTokens: 8,
    });
  });

  it("refuses real data by area 4's rule before anything is sent, and audits it", async () => {
    const sent: string[] = [];
    const decision = decideAiDestination({
      provider: "anthropic",
      classification: "internal",
      origin: "real",
    });
    expect(decision).toMatchObject({
      allowed: false,
      rule: "synthetic-data-only",
    });
    const h = harness({ provider: claude(sent), decision });

    const failure: unknown = await h.gateway
      .generateText({ ...context, origin: "real" }, input)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AiDestinationRefusedError);
    expect(sent).toHaveLength(0);
    expect(h.destinationRefusals).toHaveLength(1);
    expect(h.destinationRefusals[0]).toMatchObject({
      provider: "anthropic",
      rule: "synthetic-data-only",
    });
    expect(h.rows[0]).toMatchObject({
      status: "refused",
      reasonCode: "synthetic-data-only",
    });
  });
});
