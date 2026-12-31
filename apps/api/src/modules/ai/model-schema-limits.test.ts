import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { classifyWireAnswerSchema } from "../documents/domain/extraction/classify-wire-schema.js";
import { pageAnswerSchema } from "../documents/domain/extraction/read-page-prompt.js";
import { poModelAnswerSchema } from "../documents/domain/extraction/po-model-schema.js";
import { invoiceWireAnswerSchema } from "../documents/domain/extraction/invoice-wire-schema.js";
import { piWireAnswerSchema } from "../documents/domain/extraction/pi-wire-schema.js";
import { packingListWireAnswerSchema } from "../documents/domain/extraction/packing-list-wire-schema.js";
import { poWireAnswerSchema } from "../documents/domain/extraction/po-wire-schema.js";
import type { DocumentSparkReadService } from "../documents/document-spark-read.service.js";
import type { MasterDataService } from "../master-data/master-data.service.js";
import type { OrdersService } from "../orders/orders.service.js";
import { pictureCheckAnswerSchema } from "../profile-pictures/domain/picture-check.js";
import { SparkRun } from "../spark/spark-run.js";
import { SparkToolset } from "../spark/spark-toolset.js";
import type { AiRefusalAuditor } from "./ai-refusal.auditor.js";
import type { AiToolPermissionAsker } from "./ai-tool-permission.asker.js";
import { probeAnswerSchema } from "./ai.schemas.js";
import { jsonSchemaOf } from "./domain/json-schema.js";
import { claudeSchemaOf } from "./providers/anthropic-request.js";

// Claude's structured outputs refuse a schema that breaks these limits with
// HTTP 400, and CI runs the mock, so only a test like this sees it (issues #584
// and #595). Each schema is measured as the Claude request sends it. Every
// schema handed to generateObject belongs in SCHEMAS: find a new one with
// grep -rn "generateObject(" apps/api/src.
const MAX_UNION_PARAMETERS = 16;
const MAX_OPTIONAL_PROPERTIES = 24;
const MAX_STRICT_TOOLS = 20;
// Not Claude's limit, which it does not publish: a tripwire under it. On 18 Dec
// 2026 Claude refused the PO answer with 104 properties written out ("The
// compiled grammar is too large", #595) and accepted it with 28, its cell
// written once under $defs. An object written once counts once.
const MAX_WRITTEN_PROPERTIES = 60;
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
  ["classify-document (the type answer)", classifyWireAnswerSchema],
  ["extract-packing-list (the wire answer)", packingListWireAnswerSchema],
  ["extract-pi (the wire answer)", piWireAnswerSchema],
  ["extract-invoice (the wire answer)", invoiceWireAnswerSchema],
  ["document-vision (the page answer)", pageAnswerSchema],
  ["the picture check", pictureCheckAnswerSchema],
  ["the gateway probe", probeAnswerSchema],
];

interface Counts {
  unions: number;
  optional: number;
  properties: number;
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
    into.properties += Object.keys(properties).length;
    into.optional += Object.keys(properties).filter(
      (name) => !required.includes(name),
    ).length;
    if (object.additionalProperties !== false) into.open.push(path);
  }
  for (const [name, child] of Object.entries(object)) {
    count(child, `${path}.${name}`, into);
  }
}

function countsOf(sent: unknown): Counts {
  const into: Counts = {
    unions: 0,
    optional: 0,
    properties: 0,
    open: [],
    refused: [],
  };
  count(sent, "$", into);
  return into;
}

/** The schema exactly as the Claude request sends it. */
function limitsOf(schema: z.ZodType): Counts {
  const sent = claudeSchemaOf(jsonSchemaOf(schema));
  if (sent === null) throw new Error("Claude's strict form refused the schema");
  return countsOf(sent);
}

describe("every schema a model is asked to fill, as Claude receives it", () => {
  it.each(SCHEMAS)("%s stays inside Claude's limits", (name, schema) => {
    const found = limitsOf(schema);
    // Said out loud so that a schema near the limit shows in the run.
    console.info(
      `${name}: ${String(found.unions)} union-typed parameters of ${String(MAX_UNION_PARAMETERS)}, ${String(found.optional)} optional of ${String(MAX_OPTIONAL_PROPERTIES)}, ${String(found.properties)} properties written of ${String(MAX_WRITTEN_PROPERTIES)}`,
    );
    expect(found.unions).toBeLessThanOrEqual(MAX_UNION_PARAMETERS);
    expect(found.optional).toBeLessThanOrEqual(MAX_OPTIONAL_PROPERTIES);
    expect(found.properties).toBeLessThanOrEqual(MAX_WRITTEN_PROPERTIES);
    expect(found.open).toEqual([]);
    expect(found.refused).toEqual([]);
  });

  it("would catch the old nullable PO schema, which had 20 unions", () => {
    expect(limitsOf(poModelAnswerSchema).unions).toBeGreaterThan(
      MAX_UNION_PARAMETERS,
    );
    expect(limitsOf(poWireAnswerSchema).unions).toBe(0);
  });

  it("would catch the PO answer written out, which Claude refused as a grammar too large", () => {
    const writtenOut = countsOf(
      transformJSONSchema({ ...jsonSchemaOf(poWireAnswerSchema) }),
    );
    expect(writtenOut.properties).toBe(104);
    expect(writtenOut.properties).toBeGreaterThan(MAX_WRITTEN_PROPERTIES);
    expect(limitsOf(poWireAnswerSchema).properties).toBe(28);
  });

  it("pins the packing list's answer: 17 properties written and no union (ADR 0096 decision 3)", () => {
    const found = limitsOf(packingListWireAnswerSchema);
    expect(found.properties).toBe(17);
    expect(found.unions).toBe(0);
  });

  it("pins the PI's answer: 29 properties written and no union (ADR 0096 decision 3)", () => {
    const found = limitsOf(piWireAnswerSchema);
    expect(found.properties).toBe(29);
    expect(found.unions).toBe(0);
  });

  it("pins the invoice's answer: 27 properties written and no union (ADR 0096 decision 3)", () => {
    const found = limitsOf(invoiceWireAnswerSchema);
    expect(found.properties).toBe(27);
    expect(found.unions).toBe(0);
  });
});

// Claude counts the inputs of every strict tool in a request together, so one
// more tool can break a limit that each of them keeps to alone (ADR 0133).
describe("all the tools that Spark offers in one request, as Claude receives them", () => {
  const none = {} as unknown;
  const toolset = new SparkToolset(
    none as MasterDataService,
    none as OrdersService,
    none as DocumentSparkReadService,
    {
      ask: () => Promise.resolve({ allowed: true }),
    } as unknown as AiToolPermissionAsker,
    none as AiRefusalAuditor,
  );

  it("stay inside Claude's limits together", async () => {
    const tools = await toolset.forRun(
      new SparkRun(),
      {
        userId: "u-1",
        role: "SUPPORT",
        displayName: "Sam",
        demo: false,
        sessionId: "s-1",
      },
      {
        feature: "spark",
        promptVersion: "v",
        classification: "confidential",
        origin: "synthetic",
        actor: { userId: "u-1", role: "SUPPORT" },
        traceId: "t-1",
      },
    );
    const each = tools.map((tool) => limitsOf(tool.inputSchema));
    const together = (count: (one: Counts) => number) =>
      each.reduce((sum, one) => sum + count(one), 0);
    const optional = together((one) => one.optional);
    const unions = together((one) => one.unions);
    console.info(
      `Spark: ${String(tools.length)} tools of ${String(MAX_STRICT_TOOLS)}, ${String(optional)} optional parameters of ${String(MAX_OPTIONAL_PROPERTIES)}, ${String(unions)} union-typed of ${String(MAX_UNION_PARAMETERS)}`,
    );
    expect(tools.map(({ name }) => name)).toContain("find_documents");
    expect(tools.length).toBeLessThanOrEqual(MAX_STRICT_TOOLS);
    expect(optional).toBeGreaterThan(0);
    expect(optional).toBeLessThanOrEqual(MAX_OPTIONAL_PROPERTIES);
    expect(unions).toBeLessThanOrEqual(MAX_UNION_PARAMETERS);
    expect(each.flatMap(({ open }) => open)).toEqual([]);
    expect(each.flatMap(({ refused }) => refused)).toEqual([]);
  });
});
