import type {
  AiDestinationDecision,
  AiDestinationRequest,
} from "@orderpilot/shared";
import type {
  AiRefusalAuditor,
  DestinationRefusal,
  LimitRefusal,
} from "../../src/modules/ai/ai-refusal.auditor.js";
import type { AiUsageEntry } from "../../src/modules/ai/ai-usage.tracker.js";
import type { AiRuntime } from "../../src/modules/ai/domain/ai-runtime.js";
import {
  LlmProvider,
  type AiStepRequest,
  type AiStepResult,
  type AiStreamPart,
} from "../../src/modules/ai/domain/llm-provider.js";
import { PromptGuard } from "../../src/modules/ai/domain/prompt-guard.js";
import type { ToolRefusal } from "../../src/modules/ai/domain/tool-loop.js";
import {
  LlmGateway,
  type AiGatewayLimits,
} from "../../src/modules/ai/llm-gateway.js";
import { MockLlmProvider } from "../../src/modules/ai/providers/mock-llm-provider.js";
import { MockScriptRegistry } from "../../src/modules/ai/providers/mock-scripts.js";
import { FunctionAiDestinationPolicy } from "./policies.js";

// The gateway with fakes for everything it calls, shared by its own tests and
// by the tests of features that go through it for real. Moved out of
// llm-gateway.test.ts: a second copy would have to follow the gateway's
// constructor, and importing a test file would run its tests.

export const NONCE = "abcdef0123456789";

export const limits: AiGatewayLimits = {
  maxAttempts: 3,
  maxToolSteps: 3,
  maxImagesPerRequest: 2,
  maxOutputTokens: 256,
  timeoutMs: 5_000,
  dailyCallLimit: 100,
  dailyCostLimitUsd: "5.00",
};

export class FakeRuntime implements AiRuntime {
  readonly waits: number[] = [];
  private clock = 1_000;
  now(): number {
    this.clock += 7;
    return this.clock;
  }
  random(): number {
    return 0.5;
  }
  sleep(ms: number): Promise<void> {
    this.waits.push(ms);
    return Promise.resolve();
  }
}

export type Behaviour = AiStepResult | Error | "hang";

export const answer = (text: string, tokens = 10): AiStepResult => ({
  text,
  toolCalls: [],
  model: "some-model",
  inputTokens: tokens,
  outputTokens: tokens / 2,
  finishReason: "stop",
});

/** A provider that is NOT the mock: plays what it is told and keeps every request. */
export class ScriptedProvider extends LlmProvider {
  readonly name = "groq" as const;
  readonly kind = "openai-compatible" as const;
  readonly model = "some-model";
  readonly mock = false;
  readonly requests: AiStepRequest[] = [];
  readonly signals: AbortSignal[] = [];

  constructor(private readonly behaviours: readonly Behaviour[]) {
    super();
  }

  private next(request: AiStepRequest, signal: AbortSignal): Behaviour {
    this.requests.push(request);
    this.signals.push(signal);
    const behaviour =
      this.behaviours[
        Math.min(this.requests.length - 1, this.behaviours.length - 1)
      ];
    return behaviour ?? answer("");
  }

  step(request: AiStepRequest, signal: AbortSignal): Promise<AiStepResult> {
    const behaviour = this.next(request, signal);
    if (behaviour === "hang") return new Promise(() => undefined);
    if (behaviour instanceof Error) return Promise.reject(behaviour);
    return Promise.resolve(behaviour);
  }

  async *stream(
    request: AiStepRequest,
    signal: AbortSignal,
  ): AsyncIterable<AiStreamPart> {
    const behaviour = this.next(request, signal);
    await Promise.resolve();
    if (behaviour === "hang") await new Promise(() => undefined);
    if (behaviour instanceof Error) throw behaviour;
    if (behaviour === "hang") return;
    for (const part of behaviour.text.match(/.{1,4}/gs) ?? []) {
      yield { type: "text-delta", text: part };
    }
    yield {
      type: "finish",
      model: behaviour.model,
      inputTokens: behaviour.inputTokens,
      outputTokens: behaviour.outputTokens,
      finishReason: behaviour.finishReason,
    };
  }
}

type DailyFigure = { calls: number; costUsd: string } | "unreadable";

export interface Options {
  readonly provider?: LlmProvider;
  readonly decision?: { allowed: boolean; rule: string; reason: string };
  /** Decides each request instead, such as area 4's own function does. */
  readonly decide?: (request: AiDestinationRequest) => AiDestinationDecision;
  readonly policyThrows?: boolean;
  readonly inTransaction?: boolean;
  readonly allowTools?: boolean;
  readonly limits?: Partial<AiGatewayLimits>;
  /**
   * What today's real use reads as, or "unreadable" for a store that throws.
   * Default: nothing used. A list answers one figure for each check the
   * gateway makes, in order, and the last repeats: a run's two calls can then
   * meet different days (ADR 0096, S19).
   */
  readonly daily?: DailyFigure | readonly DailyFigure[];
  /** The audit write of a limit refusal fails. */
  readonly limitAuditFails?: boolean;
}

function isFigureList(
  figures: DailyFigure | readonly DailyFigure[],
): figures is readonly DailyFigure[] {
  return Array.isArray(figures);
}

export function harness(options: Options = {}) {
  const scripts = new MockScriptRegistry();
  const provider = options.provider ?? new MockLlmProvider(scripts);
  const rows: AiUsageEntry[] = [];
  const decisions: unknown[] = [];
  const destinationRefusals: DestinationRefusal[] = [];
  const toolRefusals: ToolRefusal[] = [];
  const limitRefusals: LimitRefusal[] = [];
  const dailyReads: number[] = [];
  const asked: { role: string; permission: string; userId: string }[] = [];
  const runtime = new FakeRuntime();
  const decision = options.decision ?? {
    allowed: true,
    rule: "provider-rule",
    reason: "fine",
  };
  const database = { inTransaction: options.inTransaction ?? false };

  const gateway = new LlmGateway(
    provider,
    new FunctionAiDestinationPolicy((request) => {
      decisions.push(request);
      return options.policyThrows
        ? Promise.reject(new Error("policy store down"))
        : Promise.resolve(options.decide?.(request) ?? decision);
    }),
    {
      record: (entry) => {
        rows.push(entry);
        return Promise.resolve();
      },
    },
    {
      destinationRefused: (refusal) => {
        destinationRefusals.push(refusal);
        return Promise.resolve();
      },
      toolRefused: (refusal) => {
        toolRefusals.push(refusal);
        return Promise.resolve();
      },
      limitRefused: (refusal) => {
        limitRefusals.push(refusal);
        return options.limitAuditFails
          ? Promise.reject(new Error("audit store down"))
          : Promise.resolve();
      },
    } satisfies Pick<
      AiRefusalAuditor,
      "destinationRefused" | "toolRefused" | "limitRefused"
    >,
    {
      ask: (request) => {
        asked.push({
          role: request.actor.role,
          permission: request.permission,
          userId: request.actor.userId,
        });
        return Promise.resolve(
          options.allowTools === false
            ? { allowed: false, reason: "role-lacks-permission" }
            : { allowed: true },
        );
      },
    },
    database,
    {
      today: (nowMs) => {
        const figures = options.daily ?? { calls: 0, costUsd: "0.0000" };
        const daily: DailyFigure = isFigureList(figures)
          ? (figures[Math.min(dailyReads.length, figures.length - 1)] ?? {
              calls: 0,
              costUsd: "0.0000",
            })
          : figures;
        dailyReads.push(nowMs);
        return daily === "unreadable"
          ? Promise.reject(new Error("usage store down"))
          : Promise.resolve({ dayStart: new Date(0), ...daily });
      },
    },
    new PromptGuard(() => NONCE),
    { ...limits, ...options.limits },
    runtime,
  );
  return {
    gateway,
    provider,
    scripts,
    rows,
    decisions,
    destinationRefusals,
    toolRefusals,
    limitRefusals,
    dailyReads,
    asked,
    runtime,
    database,
  };
}
