import { createHash } from "node:crypto";
import { PACKING_LIST_DOCUMENT_MODEL_WARNINGS } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { AiObjectInput } from "../../../ai/llm-gateway.js";
import { jsonSchemaOf } from "../../../ai/domain/json-schema.js";
import {
  EXTRACT_PACKING_LIST_FEATURE,
  EXTRACT_PACKING_LIST_INSTRUCTIONS,
  EXTRACT_PACKING_LIST_PROMPT_VERSION,
  packingListExtractionCall,
} from "./packing-list-prompt.js";
import type { PackingListWireAnswer } from "./packing-list-wire-schema.js";
import { DOCUMENT_SHOWN_LINES } from "./po-prompt.js";

const RENDERED = "=== page 1 of 1 ===\nr1 [s1@6] Packing list   [s2@55] PL-1";

describe("the prompt of extract-packing-list", () => {
  it("pins extract-packing-list/1 to the whole call: its instructions, its document and its schema (S10)", () => {
    const call = packingListExtractionCall(RENDERED);
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          instructions: call.instructions,
          documents: call.documents,
          schema: jsonSchemaOf(call.schema),
        }),
      )
      .digest("hex")
      .slice(0, 16);
    expect(
      { [EXTRACT_PACKING_LIST_PROMPT_VERSION]: fingerprint },
      "The call changed: change EXTRACT_PACKING_LIST_PROMPT_VERSION (and this record) with it.",
    ).toEqual({ "extract-packing-list/1": "80eb95ea767586dd" });
  });

  it("holds the document only in documents, under its own label, with no tools", () => {
    const call = packingListExtractionCall(RENDERED);
    expect(EXTRACT_PACKING_LIST_FEATURE).toBe("extract-packing-list");
    expect(Object.keys(call).sort()).toEqual([
      "documents",
      "instructions",
      "schema",
    ]);
    expect(call.documents).toEqual([
      { label: "document:packing-list", text: RENDERED },
    ]);
    expect(call.instructions).not.toContain("PL-1");
    const input: AiObjectInput<PackingListWireAnswer> = call;
    expect(input.tools).toBeUndefined();
  });

  it("names every key of the set by its last part, every warning the model may give, and nothing a packing list does not print", () => {
    const text = EXTRACT_PACKING_LIST_INSTRUCTIONS;
    for (const key of [
      "packingListNumber",
      "packingListDate",
      "poNumber",
      "customerName",
      "shipTo",
      "partNumber",
      "description",
      "quantity",
      "totalQuantity",
    ]) {
      expect(text).toContain(`- ${key}: `);
    }
    for (const warning of PACKING_LIST_DOCUMENT_MODEL_WARNINGS) {
      expect(text).toContain(`"${warning}"`);
    }
    expect(text).not.toContain("not_a_po");
    expect(text).not.toContain("more_than_one_currency");
    expect(text).not.toContain("unitPrice");
    expect(text).toContain("Return at most 40 lines.");
    expect(text).toContain("never put their numbers in quantity");
    expect(text.includes("\u2014")).toBe(false);
    expect(text.includes("\u2013")).toBe(false);
  });

  it("shows the document the way the PO call does, and says the shipper is never a field", () => {
    for (const line of DOCUMENT_SHOWN_LINES) {
      expect(EXTRACT_PACKING_LIST_INSTRUCTIONS).toContain(line);
    }
    expect(EXTRACT_PACKING_LIST_INSTRUCTIONS).toContain(
      "The shipper's own name and address are never a field.",
    );
    expect(EXTRACT_PACKING_LIST_INSTRUCTIONS).not.toContain("Spectra is");
  });
});
