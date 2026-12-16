import { describe, expect, it } from "vitest";
import {
  EVENT_NAMES,
  documentConfirmedDataSchema,
  documentFoundFieldSchema,
  documentReopenedDataSchema,
} from "./index.js";

const uuid = "3f1c2a54-8b1e-4c52-9f0a-6d2f0b7a1e11";

function example() {
  return {
    documentId: uuid,
    documentType: "CUSTOMER_PO",
    documentVersion: 3,
    confirmedAt: "2026-12-17T03:00:00.000Z",
    confirmedById: uuid,
    orderNo: null,
    currency: "USD",
    lines: [
      {
        lineIndex: 0,
        partNumber: "KB-1001",
        itemNo: null,
        matchStatus: "UNMATCHED",
        quantity: "12",
        unitPrice: "0.3350",
        amount: "4.02",
      },
    ],
    fields: [
      {
        id: "lines.unitPrice[0]",
        key: "lines.unitPrice",
        finalValue: "0.3350",
        readValue: "0.335",
        confidence: 0.91,
        reviewStatus: "CONFIRMED",
        page: 1,
        box: [0.1, 0.2, 0.3, 0.04],
      },
    ],
  };
}

describe("the data of document.confirmed and document.reopened", () => {
  it("names the three events of the handoff", () => {
    for (const name of [
      "document.confirmed",
      "document.reopened",
      "check.completed",
    ]) {
      expect(EVENT_NAMES).toContain(name);
    }
  });

  it("accepts a valid example, with no order and no item No. yet", () => {
    expect(documentConfirmedDataSchema.safeParse(example()).success).toBe(true);
    expect(documentReopenedDataSchema.safeParse(example()).success).toBe(true);
  });

  it("refuses a quantity given as a number", () => {
    const bad = {
      ...example(),
      lines: [{ ...example().lines[0], quantity: 12 }],
    };
    expect(documentConfirmedDataSchema.safeParse(bad).success).toBe(false);
  });

  it("refuses a line with no part number", () => {
    const line: Record<string, unknown> = { ...example().lines[0] };
    delete line.partNumber;
    const bad = { ...example(), lines: [line] };
    expect(documentConfirmedDataSchema.safeParse(bad).success).toBe(false);
  });

  it("refuses a field without finalValue", () => {
    const field: Record<string, unknown> = { ...example().fields[0] };
    delete field.finalValue;
    const bad = { ...example(), fields: [field] };
    expect(documentConfirmedDataSchema.safeParse(bad).success).toBe(false);
  });

  function withField(change: Record<string, unknown>) {
    return { ...example(), fields: [{ ...example().fields[0], ...change }] };
  }

  it.each([
    ["a confidence of 1", { confidence: 1 }],
    ["an unknown field key", { key: "lines.nothing" }],
    ["an unknown review status", { reviewStatus: "MAYBE" }],
    ["a null finalValue", { finalValue: null }],
    ["a box of three numbers", { box: [0.1, 0.2, 0.3] }],
    ["page 0", { page: 0 }],
  ])("refuses a field with %s", (_name, change) => {
    expect(
      documentConfirmedDataSchema.safeParse(withField(change)).success,
    ).toBe(false);
    expect(
      documentReopenedDataSchema.safeParse(withField(change)).success,
    ).toBe(false);
  });

  it.each([
    ["a documentId that is not a uuid", { documentId: "doc-1" }],
    ["a confirmedAt that is not a date-time", { confirmedAt: "yesterday" }],
    ["a currency of four letters", { currency: "USDX" }],
  ])("refuses %s", (_name, change) => {
    expect(
      documentConfirmedDataSchema.safeParse({ ...example(), ...change })
        .success,
    ).toBe(false);
  });

  it("refuses a bad quantity in a reopened document too", () => {
    const bad = {
      ...example(),
      lines: [{ ...example().lines[0], quantity: 12 }],
    };
    expect(documentReopenedDataSchema.safeParse(bad).success).toBe(false);
  });

  it("takes the page, box and confidence of a field the reader found", () => {
    const found = documentFoundFieldSchema
      .pick({ key: true, page: true, box: true, confidence: true })
      .parse({
        key: "lines.unitPrice",
        page: 2,
        box: [0, 0.5, 1, 0.1],
        confidence: 0.98,
      });
    expect(
      documentConfirmedDataSchema.safeParse(withField(found)).success,
    ).toBe(true);
  });
});
