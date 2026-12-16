import Anthropic from "@anthropic-ai/sdk";
import type { AiProvider, AiProviderSetting } from "@orderpilot/shared";
import type { AppConfig } from "../../../config/app-config.js";
import { AiImageLimitError, AiProviderError } from "../domain/ai-errors.js";
import {
  LlmProvider,
  type AiReplayPart,
  type AiStepRequest,
  type AiStepResult,
  type AiStreamPart,
  type AiToolCall,
  type FinishReason,
  type JsonValue,
} from "../domain/llm-provider.js";
import { mapAnthropicError } from "./anthropic-errors.js";
import { paramsOf } from "./anthropic-request.js";

// Claude, through the official Anthropic SDK (ADR 0081). The SDK's own retries
// are off: the gateway has one retry policy for every provider, and two layers
// of retrying would multiply the attempts and the cost. The key is given to the
// client by name and never read from the environment, which the SDK would
// otherwise do for the key, an auth token and a base URL.

type Settings = AppConfig["ai"];

const API_URL = "https://api.anthropic.com";

export interface AnthropicOptions {
  /** For a test that must see the request without a network. Production never sets it. */
  readonly fetch?: typeof globalThis.fetch;
}

type StopReason = Anthropic.Messages.StopReason;

/** `refusal` is not here: it is an error, never a finish reason. */
function finishReasonOf(reason: StopReason | null): FinishReason {
  switch (reason) {
    case "end_turn":
    case "stop_sequence":
      return "stop";
    case "tool_use":
      return "tool-calls";
    case "max_tokens":
    case "model_context_window_exceeded":
      return "length";
    default:
      return "other";
  }
}

/** Input is what was not cached, plus what was written to or read from the cache. */
function inputTokensOf(usage: {
  readonly input_tokens: number | null;
  readonly cache_creation_input_tokens: number | null;
  readonly cache_read_input_tokens: number | null;
}): number {
  return (
    (usage.input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0)
  );
}

/** A tool call whose input did not parse reaches the loop as null, which it answers as invalid arguments. */
function parseToolInput(json: string): JsonValue {
  if (json.trim() === "") return {};
  try {
    return JSON.parse(json) as JsonValue;
  } catch {
    return null;
  }
}

/**
 * The response's content exactly as the API sent it, as plain JSON. With
 * thinking always on, the next request of a tool loop must carry these blocks
 * and their signatures back unchanged. Nothing here reads them.
 */
function replayOf(content: readonly unknown[]): AiReplayPart {
  return {
    type: "replay",
    provider: "anthropic",
    data: JSON.parse(JSON.stringify(content)) as JsonValue,
  };
}

interface OpenToolCall {
  readonly id: string;
  readonly name: string;
  json: string;
}

export class AnthropicLlmProvider extends LlmProvider {
  readonly name: AiProviderSetting = "anthropic";
  readonly kind: AiProvider = "anthropic";
  readonly model: string;
  readonly mock = false;

  private readonly visionModel: string;
  private readonly imageCap: number;
  // Only the effort is kept: the key lives in the SDK client alone.
  private readonly effort: Settings["effort"];
  private readonly client: Anthropic;

  constructor(settings: Settings, options: AnthropicOptions = {}) {
    super();
    if (settings.provider !== "anthropic") {
      throw new Error(
        `AI_PROVIDER=${settings.provider} is not the Anthropic provider.`,
      );
    }
    if (settings.apiKey === null) {
      throw new Error("ANTHROPIC_API_KEY is needed. Set it in the root .env.");
    }
    if (settings.model === null) {
      throw new Error("AI_MODEL is needed. Set it in the root .env.");
    }
    this.effort = settings.effort;
    this.model = settings.model;
    this.visionModel = settings.visionModel ?? settings.model;
    this.imageCap = settings.maxImagesPerRequest;
    this.client = new Anthropic({
      apiKey: settings.apiKey,
      baseURL: API_URL,
      // Null reads as "none", not as "look in the environment".
      authToken: null,
      webhookKey: null,
      maxRetries: 0,
      timeout: settings.timeoutMs,
      // The SDK's own logger could print request details.
      logLevel: "off",
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    });
  }

  async step(
    request: AiStepRequest,
    signal: AbortSignal,
  ): Promise<AiStepResult> {
    const model = this.modelFor(request);
    try {
      const response = await this.client.messages.create(
        paramsOf(request, { effort: this.effort }, model),
        { signal },
      );
      if (response.stop_reason === "refusal") throw AiProviderError.refusal();
      let text = "";
      const toolCalls: AiToolCall[] = [];
      for (const block of response.content) {
        if (block.type === "text") text += block.text;
        // A call cut off by the token limit has a partial input, and it must never run.
        else if (
          block.type === "tool_use" &&
          response.stop_reason === "tool_use"
        ) {
          toolCalls.push({
            id: block.id,
            name: block.name,
            input: block.input as JsonValue,
          });
        }
      }
      return {
        text,
        model,
        toolCalls,
        inputTokens: inputTokensOf(response.usage),
        outputTokens: response.usage.output_tokens,
        finishReason: finishReasonOf(response.stop_reason),
        replay: replayOf(response.content),
      };
    } catch (error) {
      throw mapAnthropicError(error, signal);
    }
  }

  async *stream(
    request: AiStepRequest,
    signal: AbortSignal,
  ): AsyncGenerator<AiStreamPart> {
    const model = this.modelFor(request);
    const open = new Map<number, OpenToolCall>();
    const calls: AiToolCall[] = [];
    let inputTokens = 0;
    let outputTokens = 0;
    let stopReason: StopReason | null = null;
    let finished = false;
    let replay: AiReplayPart;
    // The SDK's stream helper builds the final message as the events arrive,
    // so the thinking blocks reach `replay` with their signatures complete.
    const messageStream = this.client.messages.stream(
      paramsOf(request, { effort: this.effort }, model),
      { signal },
    );
    try {
      for await (const event of messageStream) {
        switch (event.type) {
          case "message_start":
            inputTokens = inputTokensOf(event.message.usage);
            outputTokens = event.message.usage.output_tokens;
            break;
          case "content_block_start":
            if (event.content_block.type === "tool_use") {
              open.set(event.index, {
                id: event.content_block.id,
                name: event.content_block.name,
                json: "",
              });
            }
            break;
          case "content_block_delta":
            if (event.delta.type === "text_delta") {
              if (event.delta.text !== "") {
                yield { type: "text-delta", text: event.delta.text };
              }
            } else if (event.delta.type === "input_json_delta") {
              const call = open.get(event.index);
              if (call !== undefined) call.json += event.delta.partial_json;
            }
            break;
          case "content_block_stop": {
            const call = open.get(event.index);
            if (call !== undefined) {
              open.delete(event.index);
              calls.push({
                id: call.id,
                name: call.name,
                input: parseToolInput(call.json),
              });
            }
            break;
          }
          case "message_delta":
            stopReason = event.delta.stop_reason;
            // The delta's counts are cumulative and the input count may be absent.
            if (typeof event.usage.input_tokens === "number") {
              inputTokens = inputTokensOf(event.usage);
            }
            outputTokens = event.usage.output_tokens;
            break;
          case "message_stop":
            finished = true;
            break;
        }
      }
    } catch (error) {
      throw mapAnthropicError(error, signal);
    }
    // A stream that ends without its last event was cut short, not finished.
    if (!finished) throw AiProviderError.badResponse();
    if (stopReason === "refusal") throw AiProviderError.refusal();
    try {
      replay = replayOf((await messageStream.finalMessage()).content);
    } catch (error) {
      throw mapAnthropicError(error, signal);
    }
    // Calls are held to the end so that one cut off by the token limit never runs.
    if (stopReason === "tool_use") {
      for (const call of calls) yield { type: "tool-call", call };
    }
    yield {
      type: "finish",
      model,
      inputTokens,
      outputTokens,
      finishReason: finishReasonOf(stopReason),
      replay,
    };
  }

  /** Pages go to the vision model, which falls back to the text model. More images than the cap never leave. */
  private modelFor(request: AiStepRequest): string {
    let images = 0;
    for (const message of request.messages) {
      for (const part of message.parts) {
        if (part.type === "image") images += 1;
      }
    }
    if (images > this.imageCap) throw new AiImageLimitError(this.imageCap);
    return images > 0 ? this.visionModel : this.model;
  }
}
