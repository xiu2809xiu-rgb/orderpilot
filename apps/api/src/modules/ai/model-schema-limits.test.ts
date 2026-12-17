import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { pageAnswerSchema } from "../documents/domain/extraction/read-page-prompt.js";
import { poModelAnswerSchema } from "../documents/domain/extraction/po-model-schema.js";
import { poWireAnswerSchema } from "../documents/domain/extraction/po-wire-schema.js";
import { pictureCheckAnswerSchema } from "../profile-pictures/domain/picture-check.js";
import { probeAnswerSchema } from "./ai.schemas.js";
import { jsonSchemaOf } from "./domain/json-schema.js";

// Claude's structured outputs refuse a request whose schema passes these
// limits with HTTP 400 "Schema is too complex for compilation", and CI runs the
// mock, so only a test like this sees it (issue #584). Every schema handed to
// generateObject belongs in SCHEMAS: find a new one with
// grep -rn "generateObject(" apps/api/src.
const MAX_UNION_PARAMETERS = 16;
const MAX_OPTIONAL_PROPERTIES = 24;
const REFUSED_KEYWORDS = [
  "minLength",
  "maxLength",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "maxItems",
];

const SCHEMAS: readonly (readonly [string, z.ZodType])[] = [
  ["extract-po (the wire answer)", poWireAnswerSchema],
  ["document-vision (the page answer)", pageAnswerSchema],
  ["the picture check", pictureCheckAnswerSchema],
  ["the gateway probe", probeAnswerSchema],
];

interface Counts {
  unions: number;
  optional: number;
  open: string[];
  refused: string[];
}

function count(node: unknown, path: string, into: Counts): void {
  if (Array.isArray(node)) {
    node.forEach((item, at) => {
      count(item, `${path}[${String(at)}]`, into);
    });
    return;
  }
  if (typeof node !== "object" || node === null) return;
  const object = node as Record<string, unknown>;
  if (Array.isArray(object.type) || "anyOf" in object) into.unions += 1;
  for (const word of REFUSED_KEYWORDS) {
    if (word in object) into.refused.push(`${path}.${word}`);
  }
  if (
    "minItems" in object &&
    typeof object.minItems === "number" &&
    object.minItems > 1
  ) {
    into.refused.push(`${path}.minItems`);
  }
  const properties = object.properties;
  if (typeof properties === "object" && properties !== null) {
    const required = Array.isArray(object.required)
      ? (object.required as string[])
      : [];
    into.optional += Object.keys(properties).filter(
      (name) => !required.includes(name),
    ).length;
    if (object.additionalProperties !== false) into.open.push(path);
  }
  for (const [name, child] of Object.entries(object)) {
    count(child, `${path}.${name}`, into);
  }
}

function limitsOf(schema: z.ZodType): Counts {
  const sent = transformJSONSchema({ ...jsonSchemaOf(schema) });
  const into: Counts = { unions: 0, optional: 0, open: [], refused: [] };
  count(sent, "$", into);
  return into;
}

describe("every schema a model is asked to fill, as Claude receives it", () => {
  it.each(SCHEMAS)("%s stays inside Claude's limits", (name, schema) => {
    const found = limitsOf(schema);
    // Said out loud so that a schema near the limit shows in the run.
    console.info(
      `${name}: ${String(found.unions)} union-typed parameters of ${String(MAX_UNION_PARAMETERS)}, ${String(found.optional)} optional of ${String(MAX_OPTIONAL_PROPERTIES)}`,
    );
    expect(found.unions).toBeLessThanOrEqual(MAX_UNION_PARAMETERS);
    expect(found.optional).toBeLessThanOrEqual(MAX_OPTIONAL_PROPERTIES);
    expect(found.open).toEqual([]);
    expect(found.refused).toEqual([]);
  });

  it("would catch the old nullable PO schema, which had 20 unions", () => {
    expect(limitsOf(poModelAnswerSchema).unions).toBeGreaterThan(
      MAX_UNION_PARAMETERS,
    );
    expect(limitsOf(poWireAnswerSchema).unions).toBe(0);
  });
});
