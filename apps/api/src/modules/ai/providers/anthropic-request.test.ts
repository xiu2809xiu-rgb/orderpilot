import { describe, expect, it } from "vitest";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import { pageAnswerSchema } from "../../documents/domain/extraction/read-page-prompt.js";
import { poWireAnswerSchema } from "../../documents/domain/extraction/po-wire-schema.js";
import { jsonSchemaOf } from "../domain/json-schema.js";
import type { AiStepRequest } from "../domain/llm-provider.js";
import { paramsOf, THINKING_ROOM_TOKENS } from "./anthropic-request.js";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
// The model's own ceiling on one answer.
const MODEL_MAX_OUTPUT = 128_000;

function requestOf(maxOutputTokens: number): AiStepRequest {
  return {
    feature: "unit",
    promptVersion: "v1",
    instructions: "You read purchase orders.",
    messages: [{ role: "user", parts: [{ type: "text", text: "Read this." }] }],
    tools: [],
    maxOutputTokens,
  };
}

describe("the Claude request's token limit", () => {
  it.each(EFFORTS)(
    "is the answer budget plus the room for thinking at effort %s",
    (effort) => {
      const params = paramsOf(requestOf(8192), { effort }, "claude-opus-5-5");
      expect(params.max_tokens).toBe(8192 + THINKING_ROOM_TOKENS[effort]);
      expect(params.output_config?.effort).toBe(effort);
    },
  );

  it("holds the room ADR 0081's amendment states for each effort", () => {
    // Changing a number here is a decision: the ADR says why each is what it is.
    expect(THINKING_ROOM_TOKENS).toEqual({
      low: 2048,
      medium: 8192,
      high: 16384,
      xhigh: 24576,
      max: 32768,
    });
  });

  it("gives more room to more effort", () => {
    const rooms = EFFORTS.map((effort) => THINKING_ROOM_TOKENS[effort]);
    expect(rooms).toEqual([...rooms].sort((a, b) => a - b));
    expect(new Set(rooms).size).toBe(rooms.length);
  });

  it("stays well under the model's maximum at the answer budgets in use", () => {
    for (const effort of EFFORTS) {
      const params = paramsOf(requestOf(16_384), { effort }, "claude-opus-5-5");
      expect(params.max_tokens).toBeLessThan(MODEL_MAX_OUTPUT / 2);
    }
  });

  it("never passes the model's maximum, whatever the settings say", () => {
    const params = paramsOf(requestOf(131_072), { effort: "max" }, "m");
    expect(params.max_tokens).toBe(MODEL_MAX_OUTPUT);
  });
});

describe("a call's own effort (ADR 0085)", () => {
  it("replaces the setting for the room, the budget and the request, and only for that call", () => {
    const asked = paramsOf(
      { ...requestOf(8192), effort: "low" },
      { effort: "high" },
      "claude-opus-5-5",
    );
    expect(asked.output_config?.effort).toBe("low");
    expect(asked.max_tokens).toBe(8192 + THINKING_ROOM_TOKENS.low);
    const plain = paramsOf(requestOf(8192), { effort: "high" }, "m");
    expect(plain.output_config?.effort).toBe("high");
    expect(plain.max_tokens).toBe(8192 + THINKING_ROOM_TOKENS.high);
  });
});

describe("the Claude request's answer schema", () => {
  it("holds no union for the PO read, which Claude limits to 16 a request", () => {
    const params = paramsOf(
      {
        ...requestOf(8192),
        jsonOutput: {
          name: "extract-po",
          schema: jsonSchemaOf(poWireAnswerSchema),
        },
      },
      { effort: "low" },
      "claude-opus-5-5",
    );
    const sent = JSON.stringify(params.output_config?.format);
    expect(sent).not.toContain("anyOf");
    expect(sent).not.toContain('"type":["');
  });

  it("writes the PO cell once, under $defs, so Claude can compile the answer (#595)", () => {
    const params = paramsOf(
      {
        ...requestOf(8192),
        jsonOutput: {
          name: "extract-po",
          schema: jsonSchemaOf(poWireAnswerSchema),
        },
      },
      { effort: "low" },
      "claude-opus-5-5",
    );
    const schema = params.output_config?.format?.schema as Record<
      string,
      unknown
    >;
    // Written out 20 times, Claude refused it: "The compiled grammar is too large".
    expect(Object.keys(schema.$defs as object)).toEqual(["shared1"]);
    expect(
      JSON.stringify(schema).match(/"\$ref":"#\/\$defs\/shared1"/g),
    ).toHaveLength(20);
  });

  it("writes an object a strict tool's schema repeats once, too", () => {
    const cell = {
      type: "object",
      properties: { text: { type: "string" } },
      additionalProperties: false,
      required: ["text"],
    };
    const params = paramsOf(
      {
        ...requestOf(8192),
        tools: [
          {
            name: "find",
            description: "Finds a thing.",
            inputSchema: {
              type: "object",
              properties: { from: cell, to: cell },
              additionalProperties: false,
              required: ["from", "to"],
            },
          },
        ],
      },
      { effort: "low" },
      "claude-opus-5-5",
    );
    const tool = params.tools?.[0] as { input_schema: Record<string, unknown> };
    expect(tool.input_schema.$defs).toEqual({ shared1: cell });
    expect(tool.input_schema.properties).toEqual({
      from: { $ref: "#/$defs/shared1" },
      to: { $ref: "#/$defs/shared1" },
    });
  });

  it("sends the page read's schema as Claude accepted it, with nothing shared", () => {
    const params = paramsOf(
      {
        ...requestOf(8192),
        jsonOutput: {
          name: "document-vision",
          schema: jsonSchemaOf(pageAnswerSchema),
        },
      },
      { effort: "low" },
      "claude-opus-5-5",
    );
    expect(params.output_config?.format?.schema).toEqual(
      transformJSONSchema({ ...jsonSchemaOf(pageAnswerSchema) }),
    );
  });
});
