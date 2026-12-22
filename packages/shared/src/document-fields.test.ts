import { describe, expect, it } from "vitest";
import {
  DOCUMENT_EVIDENCE_OUTCOMES,
  DOCUMENT_EXTRACTION_WARNINGS,
  DOCUMENT_FIELD_CERTAINTIES,
  DOCUMENT_FIELD_GROUPS,
  DOCUMENT_FIELD_REASONS,
  DOCUMENT_VALUE_KINDS,
  PO_DOCUMENT_FIELD_KEYS,
  PO_DOCUMENT_FIELD_KINDS,
  PO_DOCUMENT_HEADER_KEYS,
  PO_DOCUMENT_LINE_KEYS,
  PO_DOCUMENT_MODEL_WARNINGS,
  PO_DOCUMENT_REQUIRED_KEYS,
  PO_DOCUMENT_TOTAL_KEYS,
  documentFieldId,
  documentFieldsPath,
  documentFieldsSchema,
  documentFoundFieldSchema,
  poDocumentFieldKeySchema,
} from "./document-fields.js";

const lists: readonly (readonly string[])[] = [
  PO_DOCUMENT_HEADER_KEYS,
  PO_DOCUMENT_LINE_KEYS,
  PO_DOCUMENT_TOTAL_KEYS,
  PO_DOCUMENT_FIELD_KEYS,
  DOCUMENT_FIELD_GROUPS,
  DOCUMENT_VALUE_KINDS,
  DOCUMENT_FIELD_CERTAINTIES,
  DOCUMENT_EVIDENCE_OUTCOMES,
  DOCUMENT_FIELD_REASONS,
  PO_DOCUMENT_MODEL_WARNINGS,
  DOCUMENT_EXTRACTION_WARNINGS,
];

describe("the fields of a customer PO", () => {
  it("has no duplicate in any list", () => {
    for (const list of lists) expect(new Set(list).size).toBe(list.length);
    expect(DOCUMENT_FIELD_REASONS).toHaveLength(30);
    expect(PO_DOCUMENT_FIELD_KEYS).toEqual([
      ...PO_DOCUMENT_HEADER_KEYS,
      ...PO_DOCUMENT_LINE_KEYS.map((key) => `lines.${key}`),
      ...PO_DOCUMENT_TOTAL_KEYS,
    ]);
  });

  it("starts the extraction warnings with the model's own", () => {
    expect(
      DOCUMENT_EXTRACTION_WARNINGS.slice(0, PO_DOCUMENT_MODEL_WARNINGS.length),
    ).toEqual(PO_DOCUMENT_MODEL_WARNINGS);
    expect(DOCUMENT_EXTRACTION_WARNINGS.slice(-2)).toEqual([
      "instruction_like_text",
      "lines_do_not_add_up",
    ]);
  });

  it("gives every key a kind, and requires only keys of the list", () => {
    const kinds = PO_DOCUMENT_FIELD_KEYS.map((key) => [
      key,
      PO_DOCUMENT_FIELD_KINDS[key],
    ]);
    expect(kinds.every(([, kind]) => kind !== undefined)).toBe(true);
    expect(
      kinds.filter(([, kind]) => kind !== "text").map(([key]) => key),
    ).toEqual([
      "poDate",
      "requiredDate",
      "currency",
      "billTo",
      "shipTo",
      "lines.quantity",
      "lines.unitPrice",
      "lines.amount",
      "subtotal",
      "tax",
      "freight",
      "total",
    ]);
    expect(PO_DOCUMENT_FIELD_KINDS["lines.quantity"]).toBe("quantity");
    expect(PO_DOCUMENT_FIELD_KINDS.billTo).toBe("address");
    expect(PO_DOCUMENT_FIELD_KINDS.freight).toBe("money");
    for (const key of PO_DOCUMENT_REQUIRED_KEYS) {
      expect(poDocumentFieldKeySchema.safeParse(key).success).toBe(true);
    }
    expect(PO_DOCUMENT_REQUIRED_KEYS).toHaveLength(7);
  });

  it("makes a field id as the ground truth writes it, and refuses a line key with no index or an index on another key", () => {
    expect(documentFieldId("poNumber", null)).toBe("poNumber");
    expect(documentFieldId("lines.unitPrice", 0)).toBe("lines.unitPrice[0]");
    expect(documentFieldId("lines.partNumber", 12)).toBe(
      "lines.partNumber[12]",
    );
    expect(() => documentFieldId("lines.quantity", null)).toThrow(RangeError);
    expect(() => documentFieldId("total", 0)).toThrow(RangeError);
    expect(() => documentFieldId("lines.amount", -1)).toThrow(RangeError);
    expect(() => documentFieldId("lines.amount", 1.5)).toThrow(RangeError);
  });
});

describe("the fields route's answer", () => {
  const field = {
    id: "lines.unitPrice[0]",
    key: "lines.unitPrice",
    group: "lines",
    lineIndex: 0,
    required: true,
    value: "64.30",
    printed: "64.30",
    claimed: null,
    evidence: "exact",
    segmentIds: ["s12"],
    page: 1,
    box: [0.1, 0.2, 0.1, 0.02],
    confidence: 0.92,
    uncertain: false,
    reasons: ["format_checked"],
    review: {
      status: "PENDING",
      finalValue: null,
      reviewedAt: null,
      fieldVersion: 1,
      mustBeTyped: false,
      clearedReasons: [],
    },
  };

  it("takes a field with a box, and one that is missing, with a null page and box", () => {
    expect(documentFoundFieldSchema.safeParse(field).success).toBe(true);
    const absent = {
      ...field,
      value: null,
      printed: null,
      evidence: "not_printed",
      segmentIds: [],
      page: null,
      box: null,
      confidence: 0,
      uncertain: true,
      reasons: ["required_missing"],
    };
    expect(documentFoundFieldSchema.safeParse(absent).success).toBe(true);
  });

  it("refuses a confidence of 1, a key that is not a field of a PO and a reason that is not a known one", () => {
    expect(
      documentFoundFieldSchema.safeParse({ ...field, confidence: 1 }).success,
    ).toBe(false);
    expect(
      documentFoundFieldSchema.safeParse({ ...field, key: "lines.colour" })
        .success,
    ).toBe(false);
    expect(
      documentFoundFieldSchema.safeParse({ ...field, reasons: ["because"] })
        .success,
    ).toBe(false);
  });

  it("names the reader and the lines, and builds its path", () => {
    const answer = {
      documentId: "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c",
      status: "NEEDS_REVIEW",
      documentVersion: 3,
      confirmedAt: null,
      confirmedById: null,
      lineStates: [{ lineIndex: 0, dropped: false }],
      reader: {
        mock: true,
        model: "mock-ai",
        promptVersion: "extract-po/1",
        readAt: "2026-12-14T08:00:00.000Z",
      },
      lines: 1,
      warnings: ["lines_do_not_add_up"],
      fields: [field],
      modelRead: null,
      classification: null,
    };
    expect(documentFieldsSchema.parse(answer)).toEqual(answer);
    expect(documentFieldsPath("abc")).toBe("/api/v1/documents/abc/fields");
  });
});
