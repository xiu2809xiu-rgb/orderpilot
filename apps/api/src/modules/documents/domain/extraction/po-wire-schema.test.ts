import { describe, expect, it } from "vitest";
import type { PoModelAnswer } from "./po-model-schema.js";
import { poModelAnswerSchema } from "./po-model-schema.js";
import {
  poAnswerFromWire,
  poAnswerToWire,
  poWireAnswerSchema,
} from "./po-wire-schema.js";

const cell = { text: "x", at: ["s1"], certainty: "probable" as const };

const answer: PoModelAnswer = {
  header: {
    customerName: cell,
    customerNumber: null,
    poNumber: cell,
    poDate: null,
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

describe("the wire answer of extract-po", () => {
  it("turns found false into null and keeps a found cell whole", () => {
    const wire = poWireAnswerSchema.parse(poAnswerToWire(answer));
    expect(wire.header.customerNumber.found).toBe(false);
    expect(poAnswerFromWire(wire)).toEqual(answer);
    expect(poModelAnswerSchema.parse(poAnswerFromWire(wire))).toEqual(answer);
  });

  it("ignores the text, the pieces and the certainty of a cell that is not found", () => {
    const wire = poAnswerToWire(answer);
    const noisy = {
      ...wire,
      header: {
        ...wire.header,
        poDate: {
          found: false,
          text: "made up",
          at: ["s9"],
          certainty: "clear",
        },
      },
    };
    const parsed = poAnswerFromWire(poWireAnswerSchema.parse(noisy));
    expect(parsed.header.poDate).toBeNull();
  });
});
