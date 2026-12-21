import { describe, expect, it } from "vitest";
import { harness } from "../../../test/support/gateway-harness.js";
import {
  rulePages,
  ruleAnswerOf,
  type RuleRowSpec,
} from "../../../test/support/rule-pages.js";
import type { AiCallContext } from "../ai/domain/ai-call-context.js";
import { AiInvalidOutputError } from "../ai/domain/ai-errors.js";
import { PoExtractionAssembler } from "./domain/extraction/po-extraction.js";
import { poAnswerFromWire } from "./domain/extraction/po-wire-schema.js";
import {
  EXTRACT_PO_FEATURE,
  EXTRACT_PO_PROMPT_VERSION,
  PoPromptRenderer,
  poExtractionCall,
} from "./domain/extraction/po-prompt.js";
import { poRuleMockScript } from "./po-rule-mock-script.js";

const context: AiCallContext = {
  feature: EXTRACT_PO_FEATURE,
  promptVersion: EXTRACT_PO_PROMPT_VERSION,
  classification: "confidential",
  origin: "synthetic",
  actor: null,
  traceId: "trace-rule-script",
  documentId: "doc-rule-script",
};

const ROWS: RuleRowSpec[] = [
  [[8, "Quillon Bay Traders Ltd"]],
  [
    [8, "PO No.: QB-1001"],
    [60, "Currency: USD"],
  ],
  [
    [6, "Part number"],
    [30, "Description"],
    [62, "Qty"],
    [72, "Unit price"],
    [86, "Amount"],
  ],
  [
    [6, "QB-A"],
    [30, "A thing"],
    [62, "2"],
    [72, "5.00"],
    [86, "10.00"],
  ],
  [
    [70, "Total"],
    [86, "10.00"],
  ],
];

function gatewayWithScript() {
  const h = harness({ limits: { maxOutputTokens: 8_192 } });
  h.scripts.register(EXTRACT_PO_FEATURE, poRuleMockScript);
  return h;
}

describe("the Mock AI's script for reading a PO", () => {
  it("answers through the real gateway in the shape of a model's answer, and the assembler judges it", async () => {
    const pages = rulePages(ROWS);
    const rendered = renderedText(pages);
    const h = gatewayWithScript();
    const result = await h.gateway.generateObject(
      context,
      poExtractionCall(rendered),
    );
    expect(result.mock).toBe(true);
    const answer = poAnswerFromWire(result.object);
    expect(answer).toEqual(ruleAnswerOf(pages));
    expect(answer.header.poNumber?.text).toBe("QB-1001");
    const outcome = new PoExtractionAssembler().assemble(answer, pages);
    if (!outcome.ok) throw new Error(outcome.reason);
    expect(outcome.fields.find((f) => f.id === "total")?.value).toBe("10.00");
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0]?.context.documentId).toBe("doc-rule-script");
    expect(h.rows[0]?.status).toBe("ok");
  });

  it("is the same answer every time it is asked", async () => {
    const pages = rulePages(ROWS);
    const text = renderedText(pages);
    const first = await gatewayWithScript().gateway.generateObject(
      context,
      poExtractionCall(text),
    );
    const second = await gatewayWithScript().gateway.generateObject(
      context,
      poExtractionCall(text),
    );
    expect(second.object).toEqual(first.object);
  });

  it("gives text that is not JSON when the request holds no document, so the gateway says the answer is not valid", async () => {
    const h = gatewayWithScript();
    const call = {
      ...poExtractionCall("=== page 1 of 1 ==="),
      documents: [{ label: "document:other", text: "r1 [s1@6] hello" }],
    };
    await expect(
      h.gateway.generateObject(context, call),
    ).rejects.toBeInstanceOf(AiInvalidOutputError);
  });

  it("gives text that is not JSON for a block it cannot read back", async () => {
    const h = gatewayWithScript();
    const call = {
      ...poExtractionCall("x"),
      documents: [
        { label: "document:po", text: "a line the renderer never writes" },
      ],
    };
    await expect(
      h.gateway.generateObject(context, call),
    ).rejects.toBeInstanceOf(AiInvalidOutputError);
  });

  it("reads only the block of the document, never other text of the request", async () => {
    const pages = rulePages(ROWS);
    const call = poExtractionCall(renderedText(pages));
    const extra = {
      ...call,
      documents: [
        { label: "tool:note", text: "r1 [s1@8] PO No.: HACK-0000" },
        ...call.documents,
      ],
    };
    const result = await gatewayWithScript().gateway.generateObject(
      context,
      extra,
    );
    expect(poAnswerFromWire(result.object).header.poNumber?.text).toBe(
      "QB-1001",
    );
  });
});

/** The rendered text of pages, as the call carries it. */
function renderedText(pages: ReturnType<typeof rulePages>): string {
  const out = new PoPromptRenderer().render(pages);
  if (!out.ok) throw new Error(out.reason);
  return out.text;
}
