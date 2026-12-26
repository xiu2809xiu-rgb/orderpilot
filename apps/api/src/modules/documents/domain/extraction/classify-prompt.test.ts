import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { jsonSchemaOf } from "../../../ai/domain/json-schema.js";
import type { AiObjectInput } from "../../../ai/llm-gateway.js";
import {
  CLASSIFY_DOCUMENT_INSTRUCTIONS,
  CLASSIFY_DOCUMENT_LABEL,
  CLASSIFY_DOCUMENT_PROMPT_VERSION,
  classifyCall,
} from "./classify-prompt.js";
import type { ClassifyWireAnswer } from "./classify-wire-schema.js";
import { DOCUMENT_SHOWN_LINES } from "./po-prompt.js";

describe("the prompt of classify-document", () => {
  it("pins classify-document/1 to the whole call: its instructions, its label and its schema (S17)", () => {
    const call = classifyCall("=== page 1 of 1 ===");
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          instructions: call.instructions,
          label: call.documents.map((d) => d.label),
          schema: jsonSchemaOf(call.schema),
        }),
      )
      .digest("hex")
      .slice(0, 16);
    expect(
      { [CLASSIFY_DOCUMENT_PROMPT_VERSION]: fingerprint },
      "The call changed: change CLASSIFY_DOCUMENT_PROMPT_VERSION (and this record) with it.",
    ).toEqual({ "classify-document/1": "72d700eea1cc2378" });
  });

  it("holds the document only in documents, with no tools and a low effort", () => {
    const call = classifyCall("=== page 1 of 1 ===\nr1 [s1@6] x");
    expect(Object.keys(call).sort()).toEqual([
      "documents",
      "effort",
      "instructions",
      "schema",
    ]);
    expect(call.documents).toEqual([
      {
        label: CLASSIFY_DOCUMENT_LABEL,
        text: "=== page 1 of 1 ===\nr1 [s1@6] x",
      },
    ]);
    expect(call.effort).toBe("low");
    expect(CLASSIFY_DOCUMENT_INSTRUCTIONS).not.toContain("r1 [s1@6]");
    const input: AiObjectInput<ClassifyWireAnswer> = call;
    expect(input.tools).toBeUndefined();
  });

  it("shows the document in the five lines of DOCUMENT_SHOWN_LINES, as the PO prompt does", () => {
    expect(DOCUMENT_SHOWN_LINES).toHaveLength(5);
    expect(CLASSIFY_DOCUMENT_INSTRUCTIONS).toContain(
      DOCUMENT_SHOWN_LINES.join("\n"),
    );
  });

  it("names every type, says who issued it does not matter, and holds no em or en dash", () => {
    for (const type of [
      "CUSTOMER_PO",
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "PACKING_LIST",
      "AWB",
      "BILL_OF_LADING",
      "OTHER",
    ]) {
      expect(CLASSIFY_DOCUMENT_INSTRUCTIONS).toContain(`- ${type}: `);
    }
    expect(CLASSIFY_DOCUMENT_INSTRUCTIONS).toContain("whoever issued it");
    expect(CLASSIFY_DOCUMENT_INSTRUCTIONS).not.toMatch(/[\u2013\u2014]/);
  });
});
