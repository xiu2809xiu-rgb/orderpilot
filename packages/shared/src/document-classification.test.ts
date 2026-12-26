import { describe, expect, it } from "vitest";
import {
  CLASSIFIED_DOCUMENT_TYPES,
  DOCUMENT_TYPE_EVIDENCE,
  DOCUMENT_TYPE_REASONS,
  classifiedDocumentTypeSchema,
  documentClassificationSchema,
} from "./document-classification.js";
import {
  DOCUMENT_EVIDENCE_OUTCOMES,
  DOCUMENT_FIELD_REASONS,
} from "./document-fields.js";
import { DOCUMENT_TYPES } from "./order.js";

const NEW_CODES: readonly string[] = [
  "title_does_not_name_type",
  "cited_words_not_a_title",
];

const draft = {
  type: "PACKING_LIST",
  confidence: 0.95,
  uncertain: false,
  reasons: ["reader_probable"],
  mustBeChosen: false,
  page: 1,
  box: [0.1, 0.1, 0.4, 0.05],
  segmentIds: ["p1-s1"],
  reader: {
    mock: true,
    model: "mock",
    promptVersion: "classify-document/1",
    readAt: "2026-12-22T01:00:00.000Z",
  },
  decision: null,
};

describe("the document types a reader tells apart", () => {
  it("has seven types, with no duplicate, each in DOCUMENT_TYPES", () => {
    expect(CLASSIFIED_DOCUMENT_TYPES).toHaveLength(7);
    expect(new Set(CLASSIFIED_DOCUMENT_TYPES).size).toBe(7);
    for (const type of CLASSIFIED_DOCUMENT_TYPES) {
      expect(DOCUMENT_TYPES).toContain(type);
    }
  });

  it("has no duplicate reason, in the order of the field reasons with the two new codes after reader_unsure", () => {
    expect(new Set(DOCUMENT_TYPE_REASONS).size).toBe(
      DOCUMENT_TYPE_REASONS.length,
    );
    const known = DOCUMENT_TYPE_REASONS.filter(
      (code) => !NEW_CODES.includes(code),
    );
    const fieldReasons: readonly string[] = DOCUMENT_FIELD_REASONS;
    for (const code of known) expect(fieldReasons).toContain(code);
    const order = known.map((code) => fieldReasons.indexOf(code));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const at = DOCUMENT_TYPE_REASONS.indexOf("reader_unsure");
    expect(DOCUMENT_TYPE_REASONS.slice(at + 1, at + 3)).toEqual(NEW_CODES);
  });

  it("holds the evidence words of a field but not_printed", () => {
    expect([...DOCUMENT_TYPE_EVIDENCE]).toEqual(
      DOCUMENT_EVIDENCE_OUTCOMES.filter((word) => word !== "not_printed"),
    );
  });

  it("refuses a type outside the seven", () => {
    expect(classifiedDocumentTypeSchema.safeParse("SPR_FORM").success).toBe(
      false,
    );
    expect(classifiedDocumentTypeSchema.safeParse("AWB").success).toBe(true);
  });

  it("refuses a confidence of 1 (S3)", () => {
    expect(documentClassificationSchema.safeParse(draft).success).toBe(true);
    expect(
      documentClassificationSchema.safeParse({ ...draft, confidence: 1 })
        .success,
    ).toBe(false);
    expect(
      documentClassificationSchema.safeParse({ ...draft, confidence: 0.98 })
        .success,
    ).toBe(true);
  });
});
