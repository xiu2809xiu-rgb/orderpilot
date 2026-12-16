import { describe, expect, it } from "vitest";
import {
  EVENT_NAMES,
  documentConfirmedDataSchema,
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
});
