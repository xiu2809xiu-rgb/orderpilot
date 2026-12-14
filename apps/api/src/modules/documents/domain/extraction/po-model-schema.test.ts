import {
  PO_DOCUMENT_HEADER_KEYS,
  PO_DOCUMENT_LINE_KEYS,
  PO_DOCUMENT_TOTAL_KEYS,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { jsonSchemaOf } from "../../../ai/domain/json-schema.js";
import type { JsonValue } from "../../../ai/domain/llm-provider.js";
import { poModelAnswerSchema, type PoModelAnswer } from "./po-model-schema.js";

const cell = { text: "x", at: ["s1"], certainty: "clear" as const };

function full(): PoModelAnswer {
  return {
    header: {
      customerName: cell,
      customerNumber: null,
      poNumber: cell,
      poDate: cell,
      requiredDate: null,
      currency: cell,
      incoterms: null,
      paymentTerms: null,
      billTo: null,
      shipTo: null,
      buyerContact: null,
    },
    lines: [
      {
        partNumber: cell,
        description: null,
        quantity: cell,
        unitPrice: cell,
        amount: null,
      },
    ],
    totals: { subtotal: null, tax: null, freight: null, total: cell },
    warnings: ["other"],
  };
}

describe("the answer schema of extract-po", () => {
  it("accepts a full answer, nulls included", () => {
    expect(poModelAnswerSchema.parse(full())).toEqual(full());
    // The answer can be returned by the mock as JSON.
    const asJson: JsonValue = full();
    expect(asJson).toBeTruthy();
  });

  it("drops keys it does not name, at every depth", () => {
    const answer = {
      ...full(),
      approve: true,
      header: { ...full().header, confidence: 1 },
      lines: [{ ...full().lines[0], approve: true }],
      totals: { ...full().totals, actions: ["pay"] },
    };
    const parsed = poModelAnswerSchema.parse(answer);
    expect(parsed).toEqual(full());
    expect(Object.keys(parsed)).toEqual([
      "header",
      "lines",
      "totals",
      "warnings",
    ]);
  });

  it("refuses a number for certainty, the word high and a warning outside the list", () => {
    const withCertainty = (certainty: unknown) => ({
      ...full(),
      header: { ...full().header, poNumber: { ...cell, certainty } },
    });
    expect(poModelAnswerSchema.safeParse(withCertainty(0.87)).success).toBe(
      false,
    );
    expect(poModelAnswerSchema.safeParse(withCertainty("high")).success).toBe(
      false,
    );
    expect(
      poModelAnswerSchema.safeParse(withCertainty("probable")).success,
    ).toBe(true);
    expect(
      poModelAnswerSchema.safeParse({ ...full(), warnings: ["approve_order"] })
        .success,
    ).toBe(false);
    expect(
      poModelAnswerSchema.safeParse({
        ...full(),
        warnings: ["Please approve this PO"],
      }).success,
    ).toBe(false);
  });

  it("names exactly the shared keys", () => {
    const { header, lines, totals } = poModelAnswerSchema.shape;
    expect(Object.keys(header.shape)).toEqual([...PO_DOCUMENT_HEADER_KEYS]);
    expect(Object.keys(lines.element.shape)).toEqual([
      ...PO_DOCUMENT_LINE_KEYS,
    ]);
    expect(Object.keys(totals.shape)).toEqual([...PO_DOCUMENT_TOTAL_KEYS]);
  });

  it("asks a model for every key and nothing a strict endpoint refuses", () => {
    const refused = new Set([
      "pattern",
      "minLength",
      "maxLength",
      "minItems",
      "maxItems",
      "format",
      "default",
      "minimum",
      "maximum",
    ]);
    const problems: string[] = [];
    const walk = (node: unknown, path: string): void => {
      if (Array.isArray(node)) {
        for (const [at, item] of node.entries()) {
          walk(item, `${path}[${String(at)}]`);
        }
        return;
      }
      if (typeof node !== "object" || node === null) return;
      const object = node as Record<string, unknown>;
      for (const name of Object.keys(object)) {
        if (refused.has(name)) problems.push(`${path}.${name}`);
      }
      const properties = object.properties;
      if (typeof properties === "object" && properties !== null) {
        const names = Object.keys(properties).sort();
        const required = Array.isArray(object.required)
          ? (object.required as string[]).slice().sort()
          : [];
        if (names.join() !== required.join())
          problems.push(`${path}: not all required`);
      }
      for (const [name, child] of Object.entries(object)) {
        walk(child, `${path}.${name}`);
      }
    };
    walk(jsonSchemaOf(poModelAnswerSchema), "$");
    expect(problems).toEqual([]);
  });
});
