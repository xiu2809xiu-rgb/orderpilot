import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { baseEnv } from "../../../../test/support/base-env.js";
import { AppConfig } from "../../../config/app-config.js";
import { AiImageLimitError, AiProviderError } from "../domain/ai-errors.js";
import type {
  AiStepRequest,
  AiStreamPart,
  JsonSchema,
} from "../domain/llm-provider.js";
import { RetryPolicy } from "../domain/retry-policy.js";
import { AiStatusService } from "../ai-status.service.js";
import { AnthropicLlmProvider } from "./anthropic-llm-provider.js";
import { mapAnthropicError } from "./anthropic-errors.js";
import { THINKING_ROOM_TOKENS } from "./anthropic-request.js";

// The real SDK client runs here, with only its fetch replaced: the request is
// what the SDK would put on the wire, and an error is the SDK's own class.

const KEY = "sk-ant-test-marker-5b27";
const BODY_MARKER = "BODY-MARKER-prompt-and-secrets-91ac";
const SIGNAL = new AbortController().signal;
const SCHEMA: JsonSchema = {
  type: "object",
  properties: { total: { type: "number" } },
  required: ["total"],
};

interface Seen {
  readonly url: string;
  readonly headers: Headers;
  readonly body: Record<string, unknown>;
}

class FakeFetch {
  readonly seen: Seen[] = [];

  constructor(private readonly respond: () => Response) {}

  readonly fetch: typeof globalThis.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    this.seen.push({
      url,
      headers: new Headers(init?.headers),
      body: JSON.parse(
        typeof init?.body === "string" ? init.body : "{}",
      ) as Record<string, unknown>,
    });
    return Promise.resolve(this.respond());
  };

  get last(): Seen {
    const last = this.seen.at(-1);
    if (last === undefined) throw new Error("No request was made.");
    return last;
  }
}

function message(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: [{ type: "text", text: "Hello." }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 12, output_tokens: 5 },
    ...over,
  };
}

function json(body: unknown, status = 200, headers = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function sse(events: readonly Record<string, unknown>[]): Response {
  const text = events
    .map(
      (event) =>
        `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`,
    )
    .join("");
  return new Response(text, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

function settingsOf(extra: NodeJS.ProcessEnv = {}): AppConfig["ai"] {
  return AppConfig.fromEnv(
    baseEnv({
      AI_PROVIDER: "anthropic",
      ANTHROPIC_API_KEY: KEY,
      AI_MODEL: "claude-opus-5-5",
      ...extra,
    }),
  ).ai;
}

function providerWith(
  respond: () => Response,
  extra: NodeJS.ProcessEnv = {},
): { provider: AnthropicLlmProvider; net: FakeFetch } {
  const net = new FakeFetch(respond);
  return {
    provider: new AnthropicLlmProvider(settingsOf(extra), { fetch: net.fetch }),
    net,
  };
}

function requestOf(over: Partial<AiStepRequest> = {}): AiStepRequest {
  return {
    feature: "unit",
    promptVersion: "v1",
    instructions: "You read purchase orders.",
    messages: [{ role: "user", parts: [{ type: "text", text: "Read this." }] }],
    tools: [],
    maxOutputTokens: 256,
    ...over,
  };
}

async function failureOf(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("It was expected to fail.");
}

async function collect(
  parts: AsyncIterable<AiStreamPart>,
): Promise<AiStreamPart[]> {
  const out: AiStreamPart[] = [];
  for await (const part of parts) out.push(part);
  return out;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the Claude provider's request", () => {
  it("sends text to the Messages API with the key, the effort and nothing Opus refuses", async () => {
    const { provider, net } = providerWith(() => json(message()));

    const result = await provider.step(requestOf(), SIGNAL);

    expect(net.last.url).toBe("https://api.anthropic.com/v1/messages");
    // This SDK version sends the key as a bearer token.
    expect(net.last.headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(net.last.body).toEqual({
      model: "claude-opus-5-5",
      max_tokens: 256 + THINKING_ROOM_TOKENS.medium,
      system: "You read purchase orders.",
      messages: [
        { role: "user", content: [{ type: "text", text: "Read this." }] },
      ],
      output_config: { effort: "medium" },
    });
    for (const refused of [
      "thinking",
      "temperature",
      "top_p",
      "top_k",
      "tool_choice",
    ]) {
      expect(net.last.body, refused).not.toHaveProperty(refused);
    }
    expect(result).toEqual({
      text: "Hello.",
      model: "claude-opus-5-5",
      toolCalls: [],
      inputTokens: 12,
      outputTokens: 5,
      finishReason: "stop",
      replay: {
        type: "replay",
        provider: "anthropic",
        data: [{ type: "text", text: "Hello." }],
      },
    });
  });

  it("sends the effort that is set", async () => {
    const { provider, net } = providerWith(() => json(message()), {
      AI_EFFORT: "xhigh",
    });
    await provider.step(requestOf(), SIGNAL);
    expect(net.last.body.output_config).toEqual({ effort: "xhigh" });
  });

  it("asks for JSON with a strict schema in output_config.format", async () => {
    const { provider, net } = providerWith(() =>
      json(message({ content: [{ type: "text", text: '{"total":7}' }] })),
    );

    const result = await provider.step(
      requestOf({ jsonOutput: { name: "total", schema: SCHEMA } }),
      SIGNAL,
    );

    expect(net.last.body.output_config).toEqual({
      effort: "medium",
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: { total: { type: "number" } },
          required: ["total"],
          additionalProperties: false,
        },
      },
    });
    expect(result.text).toBe('{"total":7}');
  });

  it("lists a tool as strict and maps the model's call back", async () => {
    const { provider, net } = providerWith(() =>
      json(
        message({
          content: [
            { type: "text", text: "Looking." },
            {
              type: "tool_use",
              id: "toolu_1",
              name: "stock",
              input: { sku: "A1" },
            },
          ],
          stop_reason: "tool_use",
        }),
      ),
    );

    const result = await provider.step(
      requestOf({
        tools: [
          {
            name: "stock",
            description: "Stock of an item.",
            inputSchema: SCHEMA,
          },
        ],
      }),
      SIGNAL,
    );

    expect(net.last.body.tools).toEqual([
      {
        name: "stock",
        description: "Stock of an item.",
        strict: true,
        input_schema: {
          type: "object",
          properties: { total: { type: "number" } },
          required: ["total"],
          additionalProperties: false,
        },
      },
    ]);
    expect(net.last.body).not.toHaveProperty("tool_choice");
    expect(result.toolCalls).toEqual([
      { id: "toolu_1", name: "stock", input: { sku: "A1" } },
    ]);
    expect(result.finishReason).toBe("tool-calls");
  });

  it("sends a tool's answer back as a tool_result in a user turn", async () => {
    const { provider, net } = providerWith(() => json(message()));

    await provider.step(
      requestOf({
        messages: [
          { role: "user", parts: [{ type: "text", text: "Stock?" }] },
          {
            role: "assistant",
            parts: [
              { type: "text", text: "" },
              { type: "tool-call", id: "toolu_1", name: "stock", input: null },
            ],
          },
          {
            role: "tool",
            parts: [
              {
                type: "tool-result",
                id: "toolu_1",
                name: "stock",
                output: "9",
                isError: true,
              },
            ],
          },
        ],
      }),
      SIGNAL,
    );

    expect(net.last.body.messages).toEqual([
      { role: "user", content: [{ type: "text", text: "Stock?" }] },
      {
        role: "assistant",
        // The empty text is dropped, and null arguments become an empty object.
        content: [
          { type: "tool_use", id: "toolu_1", name: "stock", input: {} },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "toolu_1",
            content: "9",
            is_error: true,
          },
        ],
      },
    ]);
  });

  it("sends a page image as base64 to the vision model", async () => {
    const { provider, net } = providerWith(() => json(message()), {
      AI_VISION_MODEL: "claude-sonnet-5-5",
    });

    const result = await provider.step(
      requestOf({
        messages: [
          {
            role: "user",
            parts: [
              { type: "image", mediaType: "image/png", dataBase64: "QUJD" },
              { type: "text", text: "Read the page." },
            ],
          },
        ],
      }),
      SIGNAL,
    );

    expect(net.last.body.model).toBe("claude-sonnet-5-5");
    expect(net.last.body.messages).toEqual([
      {
        role: "user",
        content: [
          {
            type: "image",
            source: { type: "base64", media_type: "image/png", data: "QUJD" },
          },
          { type: "text", text: "Read the page." },
        ],
      },
    ]);
    expect(result.model).toBe("claude-sonnet-5-5");
  });

  it("refuses more images than the cap before anything is sent", async () => {
    const { provider, net } = providerWith(() => json(message()), {
      AI_MAX_IMAGES_PER_REQUEST: "1",
    });
    const page = {
      type: "image",
      mediaType: "image/png",
      dataBase64: "QUJD",
    } as const;

    const error = await failureOf(() =>
      provider.step(
        requestOf({ messages: [{ role: "user", parts: [page, page] }] }),
        SIGNAL,
      ),
    );

    expect(error).toBeInstanceOf(AiImageLimitError);
    expect(net.seen).toHaveLength(0);
  });

  it("ignores a base URL, a token and a key in the environment", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://elsewhere.example.test");
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "ambient-token");
    vi.stubEnv("ANTHROPIC_API_KEY", "ambient-key");
    const { provider, net } = providerWith(() => json(message()));

    await provider.step(requestOf(), SIGNAL);

    expect(net.last.url).toBe("https://api.anthropic.com/v1/messages");
    // This SDK version sends the key as a bearer token.
    expect(net.last.headers.get("authorization")).toBe(`Bearer ${KEY}`);
  });

  it("does not start without a key or a model, and names the variable", () => {
    expect(
      () => new AnthropicLlmProvider({ ...settingsOf(), apiKey: null }),
    ).toThrow(/ANTHROPIC_API_KEY.*root \.env/);
    expect(
      () => new AnthropicLlmProvider({ ...settingsOf(), model: null }),
    ).toThrow(/AI_MODEL/);
    expect(
      () => new AnthropicLlmProvider({ ...settingsOf(), provider: "groq" }),
    ).toThrow(/not the Anthropic provider/);
  });
});

describe("the Claude provider's answer", () => {
  it("reads the token counts, with the cache counts added to the input", async () => {
    const { provider } = providerWith(() =>
      json(
        message({
          usage: {
            input_tokens: 10,
            cache_creation_input_tokens: 100,
            cache_read_input_tokens: 1000,
            output_tokens: 42,
          },
        }),
      ),
    );
    const result = await provider.step(requestOf(), SIGNAL);
    expect(result).toMatchObject({ inputTokens: 1110, outputTokens: 42 });
  });

  it("maps max_tokens to length and never runs a call the limit cut off", async () => {
    const { provider } = providerWith(() =>
      json(
        message({
          content: [
            {
              type: "tool_use",
              id: "toolu_1",
              name: "stock",
              input: { sku: "A" },
            },
          ],
          stop_reason: "max_tokens",
        }),
      ),
    );
    const result = await provider.step(requestOf(), SIGNAL);
    expect(result.finishReason).toBe("length");
    expect(result.toolCalls).toEqual([]);
  });

  it("treats a refusal as its own error, never as empty text, and never tries again", async () => {
    const { provider } = providerWith(() =>
      json(message({ content: [], stop_reason: "refusal" })),
    );

    const error = await failureOf(() => provider.step(requestOf(), SIGNAL));

    expect(error).toBeInstanceOf(AiProviderError);
    expect(error).toMatchObject({
      reasonCode: "provider-refusal",
      outcome: "error",
    });
    expect(new RetryPolicy().isTransient(error)).toBe(false);
  });
});

describe("a failure of the Claude provider", () => {
  const retry = new RetryPolicy();

  it.each([
    [400, "provider-http-400", false],
    [401, "provider-http-401", false],
    [403, "provider-http-403", false],
    [404, "provider-http-404", false],
    [429, "provider-http-429", true],
    [500, "provider-http-500", true],
    [529, "provider-http-529", true],
  ])("is %i, coded %s, and retried: %s", async (status, code, retried) => {
    const { provider, net } = providerWith(() =>
      json(
        { type: "error", error: { type: "x", message: BODY_MARKER } },
        status,
      ),
    );

    const error = await failureOf(() => provider.step(requestOf(), SIGNAL));

    expect(error).toBeInstanceOf(AiProviderError);
    expect(error).toMatchObject({ reasonCode: code, outcome: "error" });
    expect(retry.isTransient(error)).toBe(retried);
    // The SDK's own retries are off: one request, however it ended.
    expect(net.seen).toHaveLength(1);
  });

  it("carries the wait a rate limit asked for", async () => {
    const { provider } = providerWith(() =>
      json(
        { type: "error", error: { type: "rate_limit_error", message: "x" } },
        429,
        {
          "retry-after": "7",
        },
      ),
    );
    const error = await failureOf(() => provider.step(requestOf(), SIGNAL));
    expect(error).toMatchObject({
      reasonCode: "provider-http-429",
      retryAfterMs: 7000,
    });
  });

  it("is a network failure when nothing answers", async () => {
    const provider = new AnthropicLlmProvider(settingsOf(), {
      fetch: () => Promise.reject(new TypeError(`fetch failed ${BODY_MARKER}`)),
    });

    const error = await failureOf(() => provider.step(requestOf(), SIGNAL));

    expect(error).toMatchObject({ reasonCode: "provider-network" });
    expect(retry.isTransient(error)).toBe(true);
  });

  it("maps the SDK's timeout class to a timeout that is not retried", () => {
    const error = mapAnthropicError(
      new Anthropic.APIConnectionTimeoutError(),
      SIGNAL,
    );
    expect(error).toMatchObject({
      reasonCode: "provider-timeout",
      outcome: "timeout",
    });
    expect(retry.isTransient(error)).toBe(false);
  });

  it("maps an error event in the middle of a stream by its type", () => {
    const error = mapAnthropicError(
      new Anthropic.APIError(
        undefined,
        { type: "error" },
        undefined,
        undefined,
        "overloaded_error",
      ),
      SIGNAL,
    );
    expect(error).toMatchObject({ reasonCode: "provider-http-529" });
    expect(retry.isTransient(error)).toBe(true);
  });

  it("passes an abort on untouched, for the gateway to tell its timeout from a cancel", () => {
    const abort = new Anthropic.APIUserAbortError();
    expect(mapAnthropicError(abort, SIGNAL)).toBe(abort);
    const controller = new AbortController();
    controller.abort();
    const other = new Error("x");
    expect(mapAnthropicError(other, controller.signal)).toBe(other);
  });

  it("never lets the key, the response body or the address out in the error", async () => {
    const { provider } = providerWith(() =>
      json(
        {
          type: "error",
          error: { type: "authentication_error", message: BODY_MARKER },
        },
        401,
      ),
    );

    const error = await failureOf(() => provider.step(requestOf(), SIGNAL));

    const text = [
      String(error),
      (error as Error).stack ?? "",
      JSON.stringify(error),
      JSON.stringify(Object.getOwnPropertyNames(error)),
      String((error as Error).cause),
    ].join("\n");
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(BODY_MARKER);
    expect(text).not.toContain("api.anthropic.com");
  });

  it("keeps the key out of the status card, a log line and the provider itself", async () => {
    const lines: string[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(" "));
      });
    }
    const { provider } = providerWith(() =>
      json(
        { type: "error", error: { type: "api_error", message: BODY_MARKER } },
        500,
      ),
    );
    await failureOf(() => provider.step(requestOf(), SIGNAL));

    const status = JSON.stringify(new AiStatusService(provider).status());
    expect(status).toBe(
      '{"provider":"anthropic","kind":"anthropic","model":"claude-opus-5-5","mock":false}',
    );
    expect(status).not.toContain(KEY);
    expect(lines.join("\n")).not.toContain(KEY);
    expect(lines.join("\n")).not.toContain(BODY_MARKER);
    // The SDK client is circular, so look at what is plain text on the provider.
    const plain = Object.values(provider).filter((v) => typeof v === "string");
    expect(plain.join("\n")).not.toContain(KEY);
  });
});

describe("the Claude provider's stream", () => {
  const start = {
    type: "message_start",
    message: message({
      content: [],
      stop_reason: null,
      usage: { input_tokens: 20, output_tokens: 1 },
    }),
  };
  const stop = { type: "message_stop" };

  function delta(stopReason: string, output = 9): Record<string, unknown> {
    return {
      type: "message_delta",
      delta: { stop_reason: stopReason, stop_sequence: null },
      usage: { output_tokens: output },
    };
  }

  it("yields the text as it comes and the usage at the end", async () => {
    const { provider, net } = providerWith(() =>
      sse([
        start,
        {
          type: "content_block_start",
          index: 0,
          content_block: { type: "text", text: "" },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "Hel" },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "lo." },
        },
        { type: "content_block_stop", index: 0 },
        delta("end_turn"),
        stop,
      ]),
    );

    const parts = await collect(provider.stream(requestOf(), SIGNAL));

    expect(net.last.body.stream).toBe(true);
    expect(net.last.body.max_tokens).toBe(256 + THINKING_ROOM_TOKENS.medium);
    expect(parts).toEqual([
      { type: "text-delta", text: "Hel" },
      { type: "text-delta", text: "lo." },
      {
        type: "finish",
        model: "claude-opus-5-5",
        inputTokens: 20,
        outputTokens: 9,
        finishReason: "stop",
        replay: {
          type: "replay",
          provider: "anthropic",
          data: [{ type: "text", text: "Hello." }],
        },
      },
    ]);
  });

  it("assembles a tool call from its JSON pieces", async () => {
    const { provider } = providerWith(() =>
      sse([
        start,
        {
          type: "content_block_start",
          index: 0,
          content_block: {
            type: "tool_use",
            id: "toolu_1",
            name: "stock",
            input: {},
          },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "input_json_delta", partial_json: '{"sku"' },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "input_json_delta", partial_json: ':"A1"}' },
        },
        { type: "content_block_stop", index: 0 },
        delta("tool_use"),
        stop,
      ]),
    );

    const parts = await collect(provider.stream(requestOf(), SIGNAL));

    expect(parts[0]).toEqual({
      type: "tool-call",
      call: { id: "toolu_1", name: "stock", input: { sku: "A1" } },
    });
    expect(parts[1]).toMatchObject({
      type: "finish",
      finishReason: "tool-calls",
    });
  });

  it("hands a call whose JSON does not parse to the loop as null", async () => {
    const { provider } = providerWith(() =>
      sse([
        start,
        {
          type: "content_block_start",
          index: 0,
          content_block: {
            type: "tool_use",
            id: "toolu_1",
            name: "stock",
            input: {},
          },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "input_json_delta", partial_json: '{"sku' },
        },
        { type: "content_block_stop", index: 0 },
        delta("tool_use"),
        stop,
      ]),
    );
    const parts = await collect(provider.stream(requestOf(), SIGNAL));
    expect(parts[0]).toMatchObject({
      type: "tool-call",
      call: { input: null },
    });
  });

  it("fails on a refusal, even after text has been sent on", async () => {
    const { provider } = providerWith(() =>
      sse([
        start,
        // The SDK's stream helper builds the message and needs the block's start.
        {
          type: "content_block_start",
          index: 0,
          content_block: { type: "text", text: "" },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "I" },
        },
        delta("refusal"),
        stop,
      ]),
    );
    const seen: AiStreamPart[] = [];
    const error = await failureOf(async () => {
      for await (const part of provider.stream(requestOf(), SIGNAL))
        seen.push(part);
    });
    expect(error).toMatchObject({ reasonCode: "provider-refusal" });
    expect(seen.some((part) => part.type === "finish")).toBe(false);
  });

  it("fails on a stream that ends before its last event", async () => {
    const { provider } = providerWith(() => sse([start]));
    const error = await failureOf(() =>
      collect(provider.stream(requestOf(), SIGNAL)),
    );
    expect(error).toMatchObject({ reasonCode: "provider-bad-response" });
  });

  it("maps an error event inside the stream to the gateway's error", async () => {
    const { provider } = providerWith(() =>
      sse([
        start,
        {
          type: "error",
          error: { type: "overloaded_error", message: BODY_MARKER },
        },
      ]),
    );
    const error = await failureOf(() =>
      collect(provider.stream(requestOf(), SIGNAL)),
    );
    expect(error).toBeInstanceOf(AiProviderError);
    expect(error).toMatchObject({ reasonCode: "provider-http-529" });
    expect(String(error)).not.toContain(BODY_MARKER);
  });

  it("maps an HTTP failure before the stream starts", async () => {
    const { provider } = providerWith(() =>
      json(
        { type: "error", error: { type: "rate_limit_error", message: "x" } },
        429,
        {
          "retry-after": "3",
        },
      ),
    );
    const error = await failureOf(() =>
      collect(provider.stream(requestOf(), SIGNAL)),
    );
    expect(error).toMatchObject({
      reasonCode: "provider-http-429",
      retryAfterMs: 3000,
    });
  });
});

const THINKING = {
  type: "thinking",
  thinking: "The stock is needed first.",
  signature: "EqQBCgIYAhIM-signature-1",
};
const TOOL_USE = {
  type: "tool_use",
  id: "toolu_1",
  name: "stock",
  input: { sku: "A1" },
};

describe("the Claude provider's replay part", () => {
  it("returns the response's whole content array, thinking and signature included", async () => {
    const content = [
      THINKING,
      { type: "text", text: "Let me check." },
      TOOL_USE,
    ];
    const { provider } = providerWith(() =>
      json(message({ content, stop_reason: "tool_use" })),
    );

    const result = await provider.step(requestOf(), SIGNAL);

    expect(result.replay).toEqual({
      type: "replay",
      provider: "anthropic",
      data: content,
    });
    expect(result.text).toBe("Let me check.");
  });

  it("returns the same content from the stream's final message, with the signature delta applied", async () => {
    const { provider } = providerWith(() =>
      sse([
        {
          type: "message_start",
          message: message({
            content: [],
            stop_reason: null,
            usage: { input_tokens: 20, output_tokens: 1 },
          }),
        },
        {
          type: "content_block_start",
          index: 0,
          content_block: { type: "thinking", thinking: "", signature: "" },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "thinking_delta", thinking: THINKING.thinking },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "signature_delta", signature: THINKING.signature },
        },
        { type: "content_block_stop", index: 0 },
        {
          type: "content_block_start",
          index: 1,
          content_block: { type: "text", text: "" },
        },
        {
          type: "content_block_delta",
          index: 1,
          delta: { type: "text_delta", text: "Let me check." },
        },
        { type: "content_block_stop", index: 1 },
        {
          type: "content_block_start",
          index: 2,
          content_block: {
            type: "tool_use",
            id: "toolu_1",
            name: "stock",
            input: {},
          },
        },
        {
          type: "content_block_delta",
          index: 2,
          delta: { type: "input_json_delta", partial_json: '{"sku":"A1"}' },
        },
        { type: "content_block_stop", index: 2 },
        {
          type: "message_delta",
          delta: { stop_reason: "tool_use", stop_sequence: null },
          usage: { output_tokens: 9 },
        },
        { type: "message_stop" },
      ]),
    );

    const parts = await collect(provider.stream(requestOf(), SIGNAL));

    const finish = parts.at(-1);
    expect(finish).toMatchObject({
      type: "finish",
      finishReason: "tool-calls",
      replay: {
        type: "replay",
        provider: "anthropic",
        data: [THINKING, { type: "text", text: "Let me check." }, TOOL_USE],
      },
    });
  });
});

describe("the Claude request with a replay part", () => {
  const content = [
    THINKING,
    { type: "redacted_thinking", data: "opaque-blob" },
    { type: "text", text: "" },
    TOOL_USE,
  ];
  const turn = (parts: readonly unknown[]): AiStepRequest["messages"] =>
    [
      { role: "user", parts: [{ type: "text", text: "Stock?" }] },
      { role: "assistant", parts },
      {
        role: "tool",
        parts: [
          {
            type: "tool-result",
            id: "toolu_1",
            name: "stock",
            output: "9",
            isError: false,
          },
        ],
      },
    ] as AiStepRequest["messages"];

  it("sends the replayed content verbatim, thinking and signature first, with no rebuild", async () => {
    const { provider, net } = providerWith(() => json(message()));

    await provider.step(
      requestOf({
        messages: turn([
          { type: "replay", provider: "anthropic", data: content },
          { type: "tool-call", id: "toolu_1", name: "stock", input: {} },
        ]),
      }),
      SIGNAL,
    );

    const sent = net.last.body.messages as { role: string; content: unknown }[];
    // The empty text block would be dropped by a rebuild, and the input is not the call's {}.
    expect(sent[1]).toEqual({ role: "assistant", content });
  });

  it("rebuilds the turn from its parts when there is no replay part", async () => {
    const { provider, net } = providerWith(() => json(message()));

    await provider.step(
      requestOf({
        messages: turn([
          { type: "tool-call", id: "toolu_1", name: "stock", input: {} },
        ]),
      }),
      SIGNAL,
    );

    const sent = net.last.body.messages as { role: string; content: unknown }[];
    expect(sent[1]).toEqual({
      role: "assistant",
      content: [{ type: "tool_use", id: "toolu_1", name: "stock", input: {} }],
    });
  });

  it("rebuilds the turn when the replay part belongs to another provider", async () => {
    const { provider, net } = providerWith(() => json(message()));

    await provider.step(
      requestOf({
        messages: turn([
          { type: "replay", provider: "bedrock", data: content },
          { type: "tool-call", id: "toolu_1", name: "stock", input: {} },
        ]),
      }),
      SIGNAL,
    );

    const sent = net.last.body.messages as { role: string; content: unknown }[];
    expect(sent[1]).toEqual({
      role: "assistant",
      content: [{ type: "tool_use", id: "toolu_1", name: "stock", input: {} }],
    });
  });
});
