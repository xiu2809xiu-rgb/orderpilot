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
    expect(DOCUMENT_FIELD_REASONS).toHaveLength(27);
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
