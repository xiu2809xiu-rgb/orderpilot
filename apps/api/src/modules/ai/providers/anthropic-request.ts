import type Anthropic from "@anthropic-ai/sdk";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import type { AppConfig } from "../../../config/app-config.js";
import type {
  AiMessage,
  AiStepRequest,
  AiToolSpec,
  JsonSchema,
  JsonValue,
} from "../domain/llm-provider.js";
import { withSharedDefinitions } from "../domain/shared-definitions.js";

// The gateway's request in the Messages API's words. Only what Claude Opus 5.5
// accepts is ever set: no `thinking` (it always runs, adaptive), no sampling
// parameters, no forced tool choice and no prefill, because each of those is
// refused with a 400 and would fail every call.

type Params = Anthropic.Messages.MessageCreateParamsNonStreaming;
type Block = Anthropic.Messages.ContentBlockParam;

/** A tool's input is an object. The loop sends `null` for arguments that were not valid JSON, and the API refuses that. */
function objectOf(input: JsonValue): Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input)
    ? Object.fromEntries(Object.entries(input))
    : {};
}

function messageOf(message: AiMessage): Anthropic.Messages.MessageParam {
  switch (message.role) {
    case "user":
      return {
        role: "user",
        content: message.parts.flatMap((part): Block[] =>
          part.type === "image"
            ? [
                {
                  type: "image",
                  source: {
                    type: "base64",
                    media_type: part.mediaType,
                    data: part.dataBase64,
                  },
                },
              ]
            : // An empty text block is a 400.
              part.text === ""
              ? []
              : [{ type: "text", text: part.text }],
        ),
      };
    case "assistant": {
      const replay = message.parts.find(
        (part) => part.type === "replay" && part.provider === "anthropic",
      );
      // The API checks that the blocks of a tool-use turn, thinking and
      // signatures included, come back exactly as they were sent, so they are
      // not rebuilt, reordered or filtered.
      if (replay?.type === "replay" && Array.isArray(replay.data)) {
        return {
          role: "assistant",
          // The provider wrote this array from the API's own response.
          content: replay.data as unknown as Block[],
        };
      }
      return {
        role: "assistant",
        content: message.parts.flatMap((part): Block[] =>
          part.type === "replay"
            ? []
            : part.type === "tool-call"
              ? [
                  {
                    type: "tool_use",
                    id: part.id,
                    name: part.name,
                    input: objectOf(part.input),
                  },
                ]
              : part.text === ""
                ? []
                : [{ type: "text", text: part.text }],
        ),
      };
    }
    case "tool":
      // A tool's answer goes back as a user turn, and an error is told to the model.
      return {
        role: "user",
        content: message.parts.map((part): Block => ({
          type: "tool_result",
          tool_use_id: part.id,
          content: part.output,
          is_error: part.isError,
        })),
      };
  }
}

/**
 * A schema in the form the strict modes accept: every object closed, and the
 * constraints Claude does not enforce moved into the description. An object
 * that appears more than once is written once under $defs, or Claude refuses
 * the PO answer's compiled grammar as too large (#595). Null when the schema
 * cannot be made so. The gateway's zod check still decides whether an answer
 * is valid, so this only helps the model.
 */
export function claudeSchemaOf(
  schema: JsonSchema,
): Record<string, unknown> | null {
  try {
    return withSharedDefinitions(transformJSONSchema({ ...schema }));
  } catch {
    return null;
  }
}

function toolOf(spec: AiToolSpec): Anthropic.Messages.Tool {
  const strict = claudeSchemaOf(spec.inputSchema);
  if (strict !== null && strict.type === "object") {
    return {
      name: spec.name,
      description: spec.description,
      input_schema: { ...strict, type: "object" },
      strict: true,
    };
  }
  return {
    name: spec.name,
    description: spec.description,
    input_schema: { ...spec.inputSchema, type: "object" },
  };
}

const MODEL_MAX_OUTPUT_TOKENS = 128_000;

/**
 * Claude Opus 5.5 always thinks before it answers, and its thinking counts
 * toward max_tokens. A budget sized for the answer alone (forty PO lines of
 * JSON) would be spent on thinking at the higher efforts, the answer would end
 * with finish reason length, and the fields job would fail. So thinking gets
 * its own room per effort level, added to the answer budget a caller asks for,
 * which then stays the answer's. With the answer budgets in use (4096 to
 * 16384) the largest sum is under 50K, well below the model's 128K maximum;
 * a settings value so large that the sum would pass it is clamped, because the
 * API refuses more. The room is a ceiling, not a spend: tokens thinking does
 * not use are not billed.
 */
export const THINKING_ROOM_TOKENS: Readonly<
  Record<AppConfig["ai"]["effort"], number>
> = {
  low: 2048,
  medium: 8192,
  high: 16384,
  xhigh: 24576,
  max: 32768,
};

export function paramsOf(
  request: AiStepRequest,
  settings: Pick<AppConfig["ai"], "effort">,
  model: string,
): Params {
  // A schema that cannot be made strict is still sent as it is: the model is
  // better asked in the schema's own words than not at all.
  const effort = request.effort ?? settings.effort;
  const format =
    request.jsonOutput === undefined
      ? null
      : (claudeSchemaOf(request.jsonOutput.schema) ?? {
          ...request.jsonOutput.schema,
        });
  return {
    model,
    max_tokens: Math.min(
      request.maxOutputTokens + THINKING_ROOM_TOKENS[effort],
      MODEL_MAX_OUTPUT_TOKENS,
    ),
    system: request.instructions,
    messages: request.messages.map(messageOf),
    ...(request.tools.length === 0 ? {} : { tools: request.tools.map(toolOf) }),
    output_config: {
      effort,
      ...(format === null
        ? {}
        : { format: { type: "json_schema", schema: format } }),
    },
  };
}
