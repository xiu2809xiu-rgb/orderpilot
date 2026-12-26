import { createHash } from "node:crypto";
import { PI_DOCUMENT_MODEL_WARNINGS } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { AiObjectInput } from "../../../ai/llm-gateway.js";
import { jsonSchemaOf } from "../../../ai/domain/json-schema.js";
import {
  EXTRACT_INVOICE_FEATURE,
  EXTRACT_INVOICE_INSTRUCTIONS,
  EXTRACT_INVOICE_PROMPT_VERSION,
  invoiceExtractionCall,
} from "./invoice-prompt.js";
import type { InvoiceWireAnswer } from "./invoice-wire-schema.js";
import { DOCUMENT_SHOWN_LINES } from "./po-prompt.js";

const RENDERED =
  "=== page 1 of 1 ===\nr1 [s1@6] Commercial invoice   [s2@55] X-1";

describe("the prompt of extract-invoice", () => {
  it("pins extract-invoice/1 to the whole call: its instructions, its document and its schema (S10)", () => {
    const call = invoiceExtractionCall(RENDERED);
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
      { [EXTRACT_INVOICE_PROMPT_VERSION]: fingerprint },
      "The call changed: change EXTRACT_INVOICE_PROMPT_VERSION (and this record) with it.",
    ).toEqual({ "extract-invoice/1": "93c1b28da8dc28b4" });
  });

  it("holds the document only in documents, under its own label, with no tools", () => {
    const call = invoiceExtractionCall(RENDERED);
    expect(EXTRACT_INVOICE_FEATURE).toBe("extract-invoice");
    expect(Object.keys(call).sort()).toEqual([
      "documents",
      "instructions",
      "schema",
    ]);
    expect(call.documents).toEqual([
      { label: "document:invoice", text: RENDERED },
    ]);
    expect(call.instructions).not.toContain("X-1");
    const input: AiObjectInput<InvoiceWireAnswer> = call;
    expect(input.tools).toBeUndefined();
  });

  it("names every key of the set by its last part and every warning, and gives no bank field", () => {
    const text = EXTRACT_INVOICE_INSTRUCTIONS;
    for (const key of [
      "invoiceNumber",
      "invoiceDate",
      "dueDate",
      "poNumber",
      "customerName",
      "billTo",
      "shipTo",
      "incoterms",
      "paymentTerms",
      "currency",
      "partNumber",
      "description",
      "quantity",
      "unitPrice",
      "amount",
      "subtotal",
      "tax",
      "freight",
      "total",
    ]) {
      expect(text).toContain(`- ${key}: `);
    }
    for (const warning of PI_DOCUMENT_MODEL_WARNINGS) {
      expect(text).toContain(`"${warning}"`);
    }
    expect(text).not.toContain("not_a_po");
    expect(text).not.toContain("bankAccountNo");
    expect(text).toContain("Return at most 30 lines.");
    expect(text).toContain("bank details are never a field");
    expect(text).not.toContain("amountDue");
    expect(text).not.toContain("balanceDue");
    expect(text.includes("\u2014")).toBe(false);
    expect(text.includes("\u2013")).toBe(false);
  });

  it("shows the document the way the PO call does, and names the parties by role, never Spectra", () => {
    for (const line of DOCUMENT_SHOWN_LINES) {
      expect(EXTRACT_INVOICE_INSTRUCTIONS).toContain(line);
    }
    expect(EXTRACT_INVOICE_INSTRUCTIONS).toContain("The seller issued the");
    expect(EXTRACT_INVOICE_INSTRUCTIONS).not.toContain("Spectra is");
  });
});
